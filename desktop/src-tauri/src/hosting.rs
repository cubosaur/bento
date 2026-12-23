//! Settings, Hosting: where the data of Bento is. "On this PC" (local/) or "On my own server"
//! (server.rs), the folder and its copies, and the person's other devices.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::local::devices::{Device, Door};
use crate::local::tailscale::{self, State};
use crate::local::{engine, now_ms, store, usual_folder, Ask, Local, HOME};
use crate::{config, server, Shell};

/// What the data on this PC may be asked for by the page of another server, while the person moves
/// (src/lib/move.ts): "out", from here to there; "in", from there to here.
#[derive(Default)]
pub struct Share {
    door: Mutex<Option<Door>>,
    state: Mutex<Option<State>>,
    /// Turning on and off, one after the other.
    turn: Mutex<()>,
}

fn folder(app: &AppHandle) -> PathBuf {
    let shell = app.state::<Shell>();
    let picked = shell.config.lock().unwrap().folder.clone();
    picked.map(PathBuf::from).unwrap_or_else(|| usual_folder(app))
}

/// The data on this PC, opened when it is not yet.
fn opened(app: &AppHandle) -> Result<Arc<Local>, String> {
    let shell = app.state::<Shell>();
    let mut local = shell.local.lock().unwrap();
    if let Some(l) = local.as_ref() {
        return Ok(l.clone());
    }
    let l = Arc::new(Local::open(&folder(app)).map_err(|w| w.word().to_string())?);
    *local = Some(l.clone());
    Ok(l)
}

/// At the start, when the data is on this PC. An error is a word for the local page.
pub fn open_at_start(app: &AppHandle) -> Result<(), String> {
    opened(app).map(|_| ())
}

/// The other devices, when they were let in the last time.
pub fn share_at_start(app: &AppHandle) {
    let on = {
        let shell = app.state::<Shell>();
        let config = shell.config.lock().unwrap();
        config.on_this_pc && config.share
    };
    if on {
        let app = app.clone();
        std::thread::spawn(move || {
            // (After a start with Windows, Tailscale may still be on its way.)
            for wait in [0, 5, 15, 40, 90] {
                std::thread::sleep(std::time::Duration::from_secs(wait));
                if matches!(turn_on(&app), State::On(_)) {
                    break;
                }
            }
        });
    }
}

fn turn_on(app: &AppHandle) -> State {
    let share = app.state::<Share>();
    let _one = share.turn.lock().unwrap();
    let port = {
        let mut door = share.door.lock().unwrap();
        if door.is_none() {
            match Door::open(app, "") {
                Ok(d) => *door = Some(d),
                Err(e) => {
                    let s = State::Failed(e);
                    *share.state.lock().unwrap() = Some(s.clone());
                    return s;
                }
            }
        }
        door.as_ref().unwrap().port
    };
    let state = tailscale::lead(port);
    if let (State::On(at), Some(d)) = (&state, share.door.lock().unwrap().as_ref()) {
        d.called(at.split("://").nth(1).unwrap_or(""));
    }
    *share.state.lock().unwrap() = Some(state.clone());
    state
}

fn turn_off(app: &AppHandle) {
    let share = app.state::<Share>();
    let _one = share.turn.lock().unwrap();
    if let Some(d) = share.door.lock().unwrap().take() {
        d.close();
    }
    let was = share.state.lock().unwrap().take();
    if let Some(State::On(at)) = was {
        tailscale::stop(&at);
    }
}

/// Bento ends: the address leads to nothing, so it does not lead there. (It is on again at the next start.)
pub fn leave(app: &AppHandle) {
    turn_off(app);
}

fn qr(text: &str) -> Value {
    let Ok(code) = qrcodegen::QrCode::encode_text(text, qrcodegen::QrCodeEcc::Medium) else { return Value::Null };
    let path: String = (0..code.size()).flat_map(|y| (0..code.size()).map(move |x| (x, y))).filter(|(x, y)| code.get_module(*x, *y)).map(|(x, y)| format!("M{x} {y}h1v1h-1z")).collect();
    json!({ "size": code.size(), "path": path })
}

/// For the local page, when the data cannot be opened.
pub fn folder_and_copy(app: &AppHandle) -> (String, Option<u64>) {
    let at = folder(app);
    (shown(app, &at), store::last_copy(&at))
}

/// All of it for the page.
#[tauri::command]
pub async fn host_info(app: AppHandle) -> Value {
    let shell = app.state::<Shell>();
    let config = shell.config.lock().unwrap().clone();
    let at = folder(&app);
    let local = shell.local.lock().unwrap().clone();
    let state = app.state::<Share>().state.lock().unwrap().clone();
    let (word, address, more) = match state {
        _ if !config.share => ("off", None, None),
        None => ("wait", None, None),
        Some(State::Missing) => ("missing", None, None),
        Some(State::Out) => ("out", None, None),
        Some(State::NoHttps(url)) => ("https", None, Some(url)),
        Some(State::On(a)) => ("on", Some(a), None),
        Some(State::Failed(e)) => ("failed", None, Some(e)),
    };
    json!({
        "here": config.on_this_pc,
        "server": if config.on_this_pc { None } else { config.server.clone() },
        "folder": shown(&app, &at),
        "size": local.map(|l| l.store.size()),
        "copy": store::last_copy(&at),
        "data": store::has_data(&at),
        "carry": config.carry,
        "share": {
            "on": config.share, "state": word, "more": more,
            "qr": address.as_deref().map(qr), "address": address,
            "devices": config.devices.iter().map(|d| json!({ "id": d.id, "name": d.name, "kind": d.kind, "seen": d.seen })).collect::<Vec<_>>(),
        },
    })
}

/// "Documents\Bento" for a folder of the person.
fn shown(app: &AppHandle, at: &Path) -> String {
    let home = app.path().document_dir().ok().and_then(|d| Some(d.parent()?.to_path_buf()));
    home.and_then(|h| at.strip_prefix(h).ok().map(|p| p.display().to_string())).unwrap_or_else(|| at.display().to_string())
}

/// "On this PC". `carry`: what is on the server the window shows comes along: the data is opened, the
/// page brings it over, and calls this again without it.
#[tauri::command]
pub async fn host_here(app: AppHandle, carry: Option<bool>) -> Result<(), String> {
    opened(&app)?;
    let shell = app.state::<Shell>();
    let mut config = shell.config.lock().unwrap();
    if carry == Some(true) {
        config.carry = Some("in".into());
        return Ok(());
    }
    config.on_this_pc = true;
    config.kept = false;
    config.carry = None;
    // (The windows of another Bento: each origin keeps its own tabs.)
    config.windows.truncate(1);
    config::save(&app, &config);
    drop(config);
    app.request_restart();
    Ok(())
}

/// Is a Bento at this address?
#[tauri::command]
pub async fn host_look(address: String) -> Result<Value, String> {
    let home = server::clean(&address).ok_or("address")?;
    Ok(json!({ "address": home.as_str().trim_end_matches('/'), "version": server::look(&home).await? }))
}

/// "On my own server". `carry`: what is on this PC goes there: the page of that server fetches it.
#[tauri::command]
pub async fn host_server(app: AppHandle, address: String, carry: bool) -> Result<(), String> {
    server::use_it(&app, &address, carry).await
}

/// What was asked to come along is there (or the person changed their mind).
#[tauri::command]
pub fn host_carried(app: AppHandle) {
    let shell = app.state::<Shell>();
    let mut config = shell.config.lock().unwrap();
    config.carry = None;
    config::save(&app, &config);
}

/// The page of another server and the data on this PC, while the person moves: only then, only one way,
/// and only what a move needs. `body` and the answer are base64.
#[tauri::command]
pub async fn host_ask(app: AppHandle, method: String, path: String, headers: Vec<(String, String)>, body: String) -> Result<Value, String> {
    let carry = app.state::<Shell>().config.lock().unwrap().carry.clone();
    let reads = method == "GET";
    let door = reads || path.ends_with("/unlock") || path.ends_with("/lock");
    let fine = match carry.as_deref() {
        Some("out") => door,
        Some("in") => path == "/api/boot" || path.starts_with("/api/move") || (!reads && path.starts_with("/api/media/")),
        _ => false,
    };
    if !fine || !path.starts_with("/api/") {
        return Err("not now".into());
    }
    let b64 = base64::engine::general_purpose::STANDARD;
    let body = b64.decode(body).map_err(|e| e.to_string())?;
    let local = opened(&app)?;
    let home = HOME.trim_end_matches('/');
    let a = local.ask(&app, Ask { method, url: format!("{home}{path}"), headers, body, device: false });
    let kind = a.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("content-type")).map(|(_, v)| v.clone()).unwrap_or_default();
    Ok(json!({ "status": a.status, "type": kind, "body": b64.encode(a.body) }))
}

// ---------- the folder ----------

/// Pick another folder. What is there comes along; a folder that has a Bento already is opened as it
/// is. The new folder, or none when the person picked none.
#[tauri::command]
pub async fn host_folder(app: AppHandle, window: WebviewWindow) -> Result<Option<String>, String> {
    let was = folder(&app);
    let Some(mut to) = rfd::AsyncFileDialog::new().set_parent(&window).set_directory(was.parent().unwrap_or(&was)).set_title("Where Bento keeps its data").pick_folder().await.map(|f| f.path().to_path_buf()) else {
        return Ok(None);
    };
    // (A folder with other things in it gets one for Bento.)
    if !store::has_data(&to) && std::fs::read_dir(&to).map(|mut d| d.next().is_some()).unwrap_or(false) && to.file_name() != Some("Bento".as_ref()) {
        to = to.join("Bento");
    }
    if to == was {
        return Ok(None);
    }
    if to.starts_with(&was) {
        return Err("inside".into());
    }
    let there = store::has_data(&to);
    let shell = app.state::<Shell>();
    // (Every question waits meanwhile.)
    let mut local = shell.local.lock().unwrap();
    // (A question that is being answered may still write: it ends first.)
    for _ in 0..100 {
        if local.as_ref().is_none_or(|l| Arc::strong_count(l) == 1) {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    match local.as_ref() {
        Some(l) if !there => l.store.bring_to(&to).map_err(|e| {
            eprintln!("the folder: {e}");
            "folder"
        })?,
        _ => {}
    }
    let new = Local::open(&to).map_err(|w| w.word().to_string())?;
    *local = Some(Arc::new(new));
    drop(local);
    {
        let mut config = shell.config.lock().unwrap();
        config.folder = Some(to.display().to_string());
        config::save(&app, &config);
    }
    if !there {
        // (The engines of before let the file go when their last question is answered.)
        let old = was.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(5));
            store::remove_all(&old);
        });
    }
    Ok(Some(shown(&app, &to)))
}

/// Back up now.
#[tauri::command]
pub async fn host_copy(app: AppHandle) -> Result<Option<u64>, String> {
    opened(&app)?.clock("0 3 * * *")?;
    Ok(store::last_copy(&folder(&app)))
}

/// The local page: the data cannot be read, and the newest copy takes its place.
#[tauri::command]
pub async fn host_last_copy(app: AppHandle) -> Result<(), String> {
    store::use_last_copy(&folder(&app))?;
    app.request_restart();
    Ok(())
}

/// The folder in Windows.
#[tauri::command]
pub fn host_show_folder(app: AppHandle) {
    crate::window::open_folder(&folder(&app));
}

// ---------- other devices ----------

#[tauri::command]
pub async fn host_share(app: AppHandle, on: bool) -> Result<(), String> {
    {
        let shell = app.state::<Shell>();
        let mut config = shell.config.lock().unwrap();
        if on && !config.on_this_pc {
            return Err("not here".into());
        }
        config.share = on;
        config::save(&app, &config);
    }
    if on {
        turn_on(&app);
    } else {
        turn_off(&app);
    }
    Ok(())
}

/// A page of Tailscale in the browser: where to get it, or the switch it names.
#[tauri::command]
pub fn host_tailscale(app: AppHandle) {
    let state = app.state::<Share>().state.lock().unwrap().clone();
    let at = match state {
        Some(State::NoHttps(url)) => url,
        _ => "https://tailscale.com/download/windows".into(),
    };
    if let Ok(url) = url::Url::parse(&at) {
        if url.scheme() == "https" && url.host_str().is_some_and(|h| h == "tailscale.com" || h == "login.tailscale.com") {
            crate::window::open_in_browser(&url);
        }
    }
}

/// The four numbers are the same, or they are not.
#[tauri::command]
pub fn host_answer(app: AppHandle, id: String, yes: bool) -> bool {
    app.state::<Share>().door.lock().unwrap().as_ref().is_some_and(|d| d.say(&id, yes))
}

#[tauri::command]
pub fn host_remove(app: AppHandle, id: String) {
    let shell = app.state::<Shell>();
    let mut config = shell.config.lock().unwrap();
    config.devices.retain(|d: &Device| d.id != id);
    config::save(&app, &config);
}

// ---------- Forgot PIN ----------

/// Windows asks whether it is the person (its PIN, a finger, the face). "yes", "no", or "none": it
/// has nothing to ask with.
#[tauri::command]
pub async fn host_prove(window: WebviewWindow) -> String {
    #[cfg(windows)]
    {
        use windows::core::{factory, HSTRING};
        use windows::Security::Credentials::UI::{UserConsentVerificationResult, UserConsentVerifier, UserConsentVerifierAvailability};
        use windows::Win32::System::WinRT::IUserConsentVerifierInterop;
        let ask = || -> windows::core::Result<&'static str> {
            if UserConsentVerifier::CheckAvailabilityAsync()?.join()? != UserConsentVerifierAvailability::Available {
                return Ok("none");
            }
            let hwnd = window.hwnd().map_err(|_| windows::core::Error::empty())?;
            let asked: windows_future::IAsyncOperation<UserConsentVerificationResult> =
                unsafe { factory::<UserConsentVerifier, IUserConsentVerifierInterop>()?.RequestVerificationForWindowAsync(windows::Win32::Foundation::HWND(hwnd.0), &HSTRING::from("A new PIN for Bento"))? };
            Ok(if asked.join()? == UserConsentVerificationResult::Verified { "yes" } else { "no" })
        };
        let said = ask().unwrap_or("none");
        if said == "yes" {
            engine::PROVEN.store(now_ms(), Ordering::SeqCst);
        }
        said.into()
    }
    #[cfg(not(windows))]
    {
        let _ = (window, now_ms(), &engine::PROVEN, Ordering::SeqCst);
        "none".into()
    }
}
