//! Bento for Android: a window around the Bento web page, built the way the Windows app is
//! (desktop/), with Tauri 2. The page comes from the server the person chose (server_use), so a
//! deploy of Bento updates this app too. The app adds an icon, its own sign-in that stays, the
//! loading screen (../offline), the back button and the room for the bars of the phone (the last
//! two in gen/android: MainActivity.kt). The data of Bento stays on that server; on the phone are
//! its address, the sign-in and the copy that makes the start fast, in the WebView's own storage.
//!
//! Nothing here is shared with desktop/: that crate is Windows only (tabs, tray, updater).

use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

/// The bridge to the page: `window.bentoAndroid` (src/lib/android.ts).
const BRIDGE_JS: &str = include_str!("bridge.js");
/// The label of the one window.
const MAIN: &str = "main";

struct Shell {
    /// The page of Bento; empty while no server was chosen.
    home: String,
}

impl Shell {
    /// A page of Bento itself (same scheme, host and port)?
    fn is_home(&self, url: &Url) -> bool {
        Url::parse(&self.home).map(|h| h.origin() == url.origin()).unwrap_or(false)
    }
}

/// Only in a debug build: HQ_DEV_URL=http://localhost:8787/ when it was built (npm run
/// android:dev) shows the local test server, reached through `adb reverse tcp:8787 tcp:8787`.
fn dev_home() -> Option<String> {
    #[cfg(debug_assertions)]
    {
        let url = Url::parse(option_env!("HQ_DEV_URL")?).ok()?;
        return matches!(url.host_str(), Some("localhost" | "127.0.0.1")).then(|| url.to_string());
    }
    #[allow(unreachable_code)]
    None
}

// ------------------------------------------------------------------ which server

/// What a person typed, as an address: "bento.example.com" is "https://bento.example.com/". Only
/// the server counts, not a path behind it, and only with a lock (https). None: it is no address.
/// (The same as desktop/src-tauri/src/server.rs, which has the tests.)
fn clean(text: &str) -> Option<Url> {
    let text = text.trim();
    let full = if text.contains("://") { text.to_string() } else { format!("https://{text}") };
    let url = Url::parse(&full).ok()?;
    let host = url.host_str()?;
    if !matches!(url.scheme(), "http" | "https") || !host.contains('.') {
        return None;
    }
    let port = url.port().map(|p| format!(":{p}")).unwrap_or_default();
    Url::parse(&format!("https://{host}{port}/")).ok()
}

/// The file with the address, in the data of the app.
fn server_file<R: Runtime>(app: &AppHandle<R>) -> Option<std::path::PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("server.json"))
}

/// The page of the server is kept in the webview, so it opens without a connection (page_here).
fn kept_file<R: Runtime>(app: &AppHandle<R>) -> Option<std::path::PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("kept"))
}
/// A page that was opened without a connection has not said yet that it is there.
static UNSURE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The address the person chose, or none yet.
fn chosen<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let text = std::fs::read_to_string(server_file(app)?).ok()?;
    let kept: serde_json::Value = serde_json::from_str(&text).ok()?;
    clean(kept["server"].as_str()?).map(String::from)
}

/// The local page: show the Bento at this address from now on. The app starts again for it, since
/// what the window may do is decided when it opens. An error says why not: "address", "none" (no
/// Bento there), "unreachable".
#[tauri::command]
async fn server_use(app: AppHandle, address: String) -> Result<(), String> {
    let home = clean(&address).ok_or("address")?.to_string();
    let said = native_ask(&app, "look", serde_json::json!({ "home": home })).and_then(|a| a.get("value").and_then(|v| v.as_str()).map(String::from)).unwrap_or_default();
    if said != "ok" {
        return Err(if said == "none" { "none" } else { "unreachable" }.into());
    }
    let file = server_file(&app).ok_or("unreachable")?;
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    std::fs::write(&file, serde_json::json!({ "server": home }).to_string()).map_err(|_| "unreachable")?;
    if let Some(kept) = kept_file(&app) {
        let _ = std::fs::remove_file(kept);
    }
    native(&app, "restart", serde_json::json!({}));
    Ok(())
}

/// "Scan the code" on the local page: the address in the code a PC with Bento shows. "none": this
/// phone cannot scan; "": the person let it be.
#[tauri::command]
async fn server_scan(app: AppHandle) -> String {
    native_ask(&app, "scan", serde_json::json!({}))
        .and_then(|answer| answer.get("value").and_then(|v| v.as_str()).map(String::from))
        .unwrap_or_else(|| "none".into())
}

/// The page of this address may call the commands of page.json, and no other site may.
fn let_page(app: &AppHandle, home: &str) -> Result<(), Box<dyn std::error::Error>> {
    let page: serde_json::Value = serde_json::from_str(include_str!("page.json"))?;
    let mut cap = tauri::ipc::CapabilityBuilder::new("page").local(false).remote(format!("{home}*")).window("*");
    for p in page["permissions"].as_array().into_iter().flatten().filter_map(|p| p.as_str()) {
        cap = cap.permission(p);
    }
    app.add_capability(cap)?;
    Ok(())
}

/// The local page (offline/index.html): http://tauri.localhost on Android.
fn is_local_page(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

/// The sign-in pages of Cloudflare Access (the team domain: <team>.cloudflareaccess.com). The
/// one-time PIN is typed there; the way back goes through /cdn-cgi/access of Bento.
fn is_sign_in(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some_and(|h| h.ends_with(".cloudflareaccess.com"))
}

// ------------------------------------------------------------------ the Android side

/// The Kotlin part of the app (gen/android: BentoPlugin.kt): the app goes to the background, a
/// link opens in the browser of the phone.
#[cfg(target_os = "android")]
struct Native<R: Runtime>(tauri::plugin::PluginHandle<R>);

fn native_plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("bento")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                let handle = _api.register_android_plugin("io.github.cubosaur.bento", "BentoPlugin")?;
                _app.manage(Native(handle));
            }
            Ok(())
        })
        .build()
}

/// Run a command of BentoPlugin.kt. In a thread: the Kotlin side runs on the main thread of
/// Android, which may be the one that calls this (a navigation).
fn native<R: Runtime>(app: &AppHandle<R>, command: &'static str, args: serde_json::Value) {
    #[cfg(target_os = "android")]
    {
        let app = app.clone();
        std::thread::spawn(move || {
            if let Some(native) = app.try_state::<Native<R>>() {
                let _ = native.0.run_mobile_plugin::<serde_json::Value>(command, args);
            }
        });
    }
    #[cfg(not(target_os = "android"))]
    let _ = (app, command, args);
}

/// Run a command of BentoPlugin.kt and wait for what it gives. Only from an async command: those
/// do not run on the main thread of Android, where the Kotlin side answers.
fn native_ask<R: Runtime>(app: &AppHandle<R>, command: &'static str, args: serde_json::Value) -> Option<serde_json::Value> {
    #[cfg(target_os = "android")]
    {
        return app.try_state::<Native<R>>()?.0.run_mobile_plugin::<serde_json::Value>(command, args).ok();
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, command, args);
        None
    }
}

/// Open a link in the browser of the phone (or the app that takes it: mail, phone).
fn open_outside<R: Runtime>(app: &AppHandle<R>, url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto" | "tel") {
        native(app, "open", serde_json::json!({ "url": url.as_str() }));
    }
}

/// Where the window may go: Bento, the local page and the sign-in pages of Cloudflare Access.
/// Every other link opens in the browser of the phone, not in the app.
fn may_go<R: Runtime>(app: &AppHandle<R>, url: &Url) -> bool {
    match url.scheme() {
        "http" | "https" => {
            let shell = app.state::<Shell>();
            if is_local_page(url) || shell.is_home(url) || is_sign_in(url) {
                return true;
            }
            // The sign-in of Google: not in the app (Google refuses a WebView) and not in the
            // browser either, whose sign-in the app never gets. Its button is hidden on the
            // sign-in page (bridge.js); should it show after all, a tap does nothing.
            if url.host_str() == Some("accounts.google.com") {
                return false;
            }
            open_outside(app, url);
            false
        }
        "about" | "blob" | "data" | "javascript" => true,
        _ => {
            open_outside(app, url);
            false
        }
    }
}

// ------------------------------------------------------------------ commands

/// `bentoAndroid.exit()`: the app goes to the background (as the back button on Notes does). It
/// is not closed: the page lives on.
#[tauri::command]
async fn app_exit(app: AppHandle) {
    native(&app, "background", serde_json::json!({}));
}

/// `bentoAndroid.buzz()`: a short buzz, as Android gives for a long press (a finger held on a
/// thing opened its menu). The phone decides whether it is felt (its setting for touch feedback).
#[tauri::command]
async fn app_buzz(app: AppHandle) {
    native(&app, "buzz", serde_json::json!({}));
}

/// `bentoAndroid.bars(light)`: the icons of the bars of the phone dark on the light look of the
/// page, light on the dark one (1.58).
#[tauri::command]
async fn app_bars(app: AppHandle, light: bool) {
    native(&app, "bars", serde_json::json!({ "light": light }));
}

/// `bentoAndroid.widget(op, data)`: the page tells the widgets on the home screen what they show,
/// or asks what was ticked in one (src/lib/widget.ts; gen/android: Widgets.kt, WidgetStore.call).
#[tauri::command]
async fn widget_call(app: AppHandle, op: String, data: String) -> String {
    native_ask(&app, "widget", serde_json::json!({ "op": op, "data": data }))
        .and_then(|answer| answer.get("value").and_then(|v| v.as_str()).map(String::from))
        .unwrap_or_default()
}

/// `bentoAndroid.finger(op, data)`: the fingerprint of the phone as a way into the journal of the
/// page (src/plugins/journal/finger.ts; gen/android: Fingerprint.kt). "can": is a fingerprint set
/// up; "keep": guard a text behind one (the question of Android shows); "ask": give it back after
/// one; "forget". The answer is "" when the fingerprint was not given.
#[tauri::command]
async fn finger_call(app: AppHandle, op: String, data: String) -> String {
    native_ask(&app, "finger", serde_json::json!({ "op": op, "data": data }))
        .and_then(|answer| answer.get("value").and_then(|v| v.as_str()).map(String::from))
        .unwrap_or_default()
}

/// `bentoAndroid.pageHere(kept)`: the page of Bento has opened. `kept`: the webview has it, so it
/// opens without a connection too (src/sw/sw.js).
#[tauri::command]
async fn page_here(app: AppHandle, kept: bool) {
    UNSURE.store(false, std::sync::atomic::Ordering::SeqCst);
    let Some(file) = kept_file(&app) else { return };
    if kept && !file.exists() {
        let _ = std::fs::write(&file, "yes");
    } else if !kept {
        let _ = std::fs::remove_file(&file);
    }
}

/// "Try again" on the local page (Cannot connect).
#[tauri::command]
fn shell_retry(app: AppHandle) {
    connect(&app);
}

// ------------------------------------------------------------------ the window

fn open(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let shell = app.state::<Shell>();
    // Empty while no server was chosen: then the local page asks for one, and no site gets the bridge.
    let origin = Url::parse(&shell.home).map(|h| h.origin().ascii_serialization()).unwrap_or_default();
    let bridge = BRIDGE_JS.replace("__VERSION__", &app.package_info().version.to_string()).replace("__HOME__", &origin);
    let nav_app = app.clone();
    WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
        .initialization_script(bridge)
        .on_navigation(move |url| may_go(&nav_app, url))
        .build()
}

/// Can Bento be reached? (A TCP connection: the page itself is behind the sign-in.)
fn reachable(home: &Url) -> bool {
    let (Some(host), Some(port)) = (home.host_str(), home.port_or_known_default()) else { return false };
    let Ok(addrs) = (host, port).to_socket_addrs() else { return false };
    addrs.into_iter().any(|a| TcpStream::connect_timeout(&a, Duration::from_secs(4)).is_ok())
}

/// In a thread: go to Bento when it can be reached, else the local page shows "Cannot connect".
/// The local page asks for it (offline.js: at its start, Try again, and by itself after a
/// while). Not at the start of the app as on Windows: Android loads the local page after a
/// navigation sent while the window is still being made, and so undid it (Bento then came only
/// when the local page tried again after 20 seconds).
fn connect(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let Ok(home) = Url::parse(&app.state::<Shell>().home) else { return };
        let ok = reachable(&home);
        let Some(w) = app.get_webview_window(MAIN) else { return };
        // Bento or a sign-in page shows already: leave it.
        if !w.url().map(|u| is_local_page(&u)).unwrap_or(false) {
            return;
        }
        // The page is kept: it opens without a connection. (Once: when it does not load after all,
        // MainActivity.kt comes back to the local page.)
        let kept = !ok && kept_file(&app).is_some_and(|f| f.exists()) && !UNSURE.swap(true, std::sync::atomic::Ordering::SeqCst);
        if ok || kept {
            let _ = w.navigate(home);
        } else {
            // "Cannot connect" is a part of the local page.
            let _ = w.eval("window.bentoOffline && window.bentoOffline()");
        }
    });
}

// ------------------------------------------------------------------ start

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(native_plugin())
        .setup(|app| {
            let home = dev_home().or_else(|| chosen(app.handle())).unwrap_or_default();
            if !home.is_empty() {
                let_page(app.handle(), &home)?;
            }
            // The Android side asks that server too: the widgets, the tray, a file for Downloads.
            native(app.handle(), "home", serde_json::json!({ "home": home }));
            app.manage(Shell { home });
            // The local page asks for Bento (connect) as soon as it is there: offline.js.
            open(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![app_exit, app_buzz, app_bars, widget_call, finger_call, page_here, shell_retry, server_use, server_scan])
        .run(tauri::generate_context!())
        .expect("Bento could not start");
}
