//! Bento for Windows: a window around the Bento web page, built with Tauri 2. The page comes
//! from the server the person chose (server.rs), so a deploy of Bento updates this app too. The app adds its own window
//! with the title bar of the page, a taskbar icon, app updates (update.rs), and a start with Windows
//! and a place in the tray for those who want them (tray.rs). Edge WebView2 (part of Windows 11) shows the
//! page. The data of Bento is on that server, or on this PC, when the person picked that: then the
//! server runs inside this app (local/).

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod hosting;
mod local;
mod notices;
mod server;
mod tabs;
mod taskbar;
mod tray;
mod update;
mod window;

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Manager, RunEvent, WebviewWindow, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use url::Url;

use config::Config;

/// The bridge to the page: `window.hqDesktop` (src/lib/desktop.ts).
pub const BRIDGE_JS: &str = include_str!("bridge.js");
/// The name of the first window there ever was. More have names of their own (tabs.rs).
pub const MAIN: &str = "main";
/// The card that follows the pointer while a tab is dragged (tabs.rs): no window of Bento.
pub const GHOST: &str = "ghost";

pub struct Shell {
    /// The page of Bento; empty while no server was chosen (server.rs).
    pub home: String,
    /// Why the data on this PC cannot be opened, or "first:<address>" from the installer: the local
    /// page says it (offline/offline.js).
    pub trouble: Mutex<String>,
    /// The server in this app, with the data on this PC (local/). None: it was not needed yet.
    pub local: Arc<Mutex<Option<Arc<local::Local>>>>,
    /// A test build (cargo run) with HQ_DEV_URL: the page of a local test server.
    pub dev: bool,
    pub config: Mutex<Config>,
    pub browser_args: String,
    /// These windows are closing: their pages got time to save.
    pub closing: Mutex<HashSet<String>>,
    /// Their pages answered that they save and close the window themselves when all is saved: the
    /// app waits for them, however long that takes (tray.rs).
    pub held: Mutex<HashSet<String>>,
    /// These have the title bar of Windows (another site than Bento shows).
    pub framed: Mutex<HashSet<String>>,
    /// The windows of the last time were opened again.
    pub restored: AtomicBool,
    /// "Quit Bento" in the tray: every window closes for good, also when closing keeps Bento in the tray.
    pub quitting: AtomicBool,
    /// Windows started Bento (Start with Windows), not the person.
    pub autostarted: bool,
    /// A page of Bento has opened since the app last went there (window.rs: connect).
    pub here: AtomicBool,
}

impl Shell {
    /// A page of Bento itself (same scheme, host and port)?
    pub fn is_home(&self, url: &Url) -> bool {
        Url::parse(&self.home).map(|h| h.origin() == url.origin()).unwrap_or(false)
    }
}

/// Only in a test build: HQ_DEV_URL=http://localhost:8787/ shows the local test server.
fn dev_home() -> Option<String> {
    if !cfg!(debug_assertions) {
        return None;
    }
    let url = Url::parse(&std::env::var("HQ_DEV_URL").ok()?).ok()?;
    matches!(url.host_str(), Some("localhost" | "127.0.0.1")).then(|| url.to_string())
}

// ------------------------------------------------------------------ commands: window

#[tauri::command]
fn win_minimize(app: AppHandle, window: WebviewWindow) {
    if tray::minimize_to_tray(&app) {
        tray::hide(&app, &window);
    } else {
        let _ = window.minimize();
    }
}

#[tauri::command]
fn win_toggle_maximize(window: WebviewWindow) {
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
}

#[tauri::command]
fn win_is_maximized(window: WebviewWindow) -> bool {
    window.is_maximized().unwrap_or(false)
}

/// Is the window on the screen: not minimized, and not hidden in the tray? The page cannot tell:
/// for the webview it stays visible all the same (src/lib/notify.ts: canTell).
#[tauri::command]
fn win_is_shown(window: WebviewWindow) -> bool {
    window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false)
}

/// The page calls this when its changes are saved (or at once, on the local page).
#[tauri::command]
fn win_close(app: AppHandle, window: WebviewWindow) {
    tray::leave(&app, &window);
}

/// The close button of the page: the same as the close button of Windows (CloseRequested below).
/// (Not on the thread of the window: there `close` waits for the window, which waits for it.)
#[tauri::command]
fn win_request_close(window: WebviewWindow) {
    std::thread::spawn(move || {
        let _ = window.close();
    });
}

/// The page saves what is not saved and then closes the window (win_close): wait for it.
#[tauri::command]
fn win_close_hold(app: AppHandle, window: WebviewWindow) {
    app.state::<Shell>().held.lock().unwrap().insert(window.label().into());
}

/// Not everything could be saved, and the person keeps Bento open.
#[tauri::command]
fn win_close_cancel(app: AppHandle, window: WebviewWindow) {
    let shell = app.state::<Shell>();
    shell.held.lock().unwrap().remove(window.label());
    shell.closing.lock().unwrap().remove(window.label());
    shell.quitting.store(false, Ordering::SeqCst);
}

/// Saving takes more than five seconds: the page shows a warning. The window comes up (it may
/// be in the tray) and its icon on the taskbar flashes.
#[tauri::command]
fn win_attention(window: WebviewWindow) {
    let _ = window.show();
    let _ = window.unminimize();
    window::flash(&window);
}

#[tauri::command]
fn win_start_drag(app: AppHandle, window: WebviewWindow, join: Option<bool>) {
    let _ = window.start_dragging();
    if join == Some(true) && tabs::others(&app, window.label()) {
        tabs::watch_move(&app, &window);
    }
}

// ------------------------------------------------------------------ commands: updates

#[tauri::command]
fn update_status(app: AppHandle) -> Option<String> {
    update::ready_version(&app)
}

/// The page is signed in, or saw a new Bento on the server: look for a new app too.
#[tauri::command]
fn update_check(app: AppHandle) {
    update::check_soon(&app, Duration::from_secs(5 * 60));
}

/// The two switches of Settings, About.
#[tauri::command]
fn update_prefs(app: AppHandle, auto: bool, now: bool) {
    update::set_prefs(&app, auto, now);
}

/// (Async: the other windows get a moment to put away what waits for a pause in the typing.)
#[tauri::command]
async fn update_install(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let more: Vec<_> = tabs::all(&app).into_iter().filter(|w| w.label() != window.label()).collect();
    for w in &more {
        let _ = w.eval("window.dispatchEvent(new Event('hq-flush'))");
    }
    if !more.is_empty() {
        std::thread::sleep(Duration::from_millis(900));
    }
    update::install_now(&app)
}

// ------------------------------------------------------------------ commands: startup and tray

#[tauri::command]
fn prefs_get(app: AppHandle) -> tray::Prefs {
    tray::prefs(&app)
}

/// One switch of Settings: autostart, startMinimized, minimizeToTray, closeToTray (Startup &
/// window).
#[tauri::command]
fn prefs_set(app: AppHandle, key: String, value: bool) -> Result<tray::Prefs, String> {
    tray::set_pref(&app, &key, value)
}

// ------------------------------------------------------------------ commands: notifications

/// A message of Windows (at the bottom right, and in its notification centre): the page sends
/// one before an event starts (src/plugins/calendar/reminders.ts). Only text, cut to a sane length. An error
/// when Windows has notifications off: the page then shows a line in Bento.
#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    if notices::state(&app) != "on" {
        return Err("Windows notifications are off".into());
    }
    let cut = |text: String, max: usize| text.chars().take(max).collect::<String>();
    app.notification().builder().title(cut(title, 120)).body(cut(body, 240)).show().map_err(|e| e.to_string())
}

/// Does Windows show them: "on", "off" or "app" (off for Bento alone). notices.rs
#[tauri::command]
fn notify_state(app: AppHandle) -> String {
    notices::state(&app).to_string()
}

/// The page of Windows where they are turned on (Settings, Notifications: Open Windows settings).
#[tauri::command]
fn notify_settings() {
    window::open_notification_settings();
}

// ------------------------------------------------------------------ commands: "cannot connect" page

/// The page of Bento has opened. `kept`: the webview has it, so it opens without a connection too.
#[tauri::command]
fn page_here(app: AppHandle, kept: bool) {
    let shell = app.state::<Shell>();
    shell.here.store(true, Ordering::SeqCst);
    let mut config = shell.config.lock().unwrap();
    if config.kept != kept && !shell.dev {
        config.kept = kept;
        config::save(&app, &config);
    }
    drop(config);
    window::restore(&app);
}

/// What the local page has to say or to do at the start: a word (local/store.rs: Why) with the folder
/// and the newest copy, or the address from the installer. `word`: what was just met.
#[tauri::command]
fn shell_trouble(app: AppHandle, word: Option<String>) -> serde_json::Value {
    let shell = app.state::<Shell>();
    let said = word.unwrap_or_else(|| shell.trouble.lock().unwrap().clone());
    if let Some(address) = said.strip_prefix("first:") {
        shell.trouble.lock().unwrap().clear();
        return serde_json::json!({ "word": "", "address": address });
    }
    let (folder, copy) = hosting::folder_and_copy(&app);
    serde_json::json!({ "word": said, "folder": folder, "copy": copy })
}

/// The local page: start again, and look anew at the data.
#[tauri::command]
fn shell_again(app: AppHandle) {
    app.request_restart();
}

/// The page with the versions of Bento, in the browser.
#[tauri::command]
fn shell_releases() {
    if let Ok(url) = Url::parse(update::RELEASES) {
        window::open_in_browser(&url);
    }
}

#[tauri::command]
fn shell_retry(app: AppHandle, window: WebviewWindow) {
    window::connect(&app, window.label());
}

/// The windows ask the server in this app (local/).
fn ask_here(app: &AppHandle, request: tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    let local = app.state::<Shell>().local.lock().unwrap().clone();
    let a = match local {
        Some(l) => {
            let target = request.uri().path_and_query().map(|p| p.as_str()).unwrap_or("/");
            let headers = request.headers().iter().filter_map(|(k, v)| Some((k.to_string(), v.to_str().ok()?.to_string()))).collect();
            let url = format!("{}{target}", local::HOME.trim_end_matches('/'));
            let method = request.method().to_string();
            l.ask(app, local::Ask { method, url, headers, body: request.into_body(), device: false })
        }
        None => local::Answer::text(503, "text/plain", "Bento is starting"),
    };
    let mut out = tauri::http::Response::builder().status(a.status);
    for (k, v) in &a.headers {
        out = out.header(k, v);
    }
    out.body(a.body).unwrap_or_default()
}

/// Where the data is, as it was picked: the page to open ("": ask), and what is wrong with the data
/// on this PC (a word for the local page).
fn where_it_is(app: &AppHandle, config: &mut Config) -> (String, String) {
    if !config.on_this_pc && config.server.is_none() {
        match config::picked_at_install(app) {
            Some(p) if p == "pc" => {
                config.on_this_pc = true;
                config::save(app, config);
            }
            // (The local page looks whether a Bento is there: offline.js.)
            Some(address) => return (String::new(), format!("first:{address}")),
            None => {}
        }
    }
    if config.on_this_pc {
        return (local::HOME.into(), String::new());
    }
    (config.server.as_deref().and_then(server::clean).map(String::from).unwrap_or_default(), String::new())
}

/// The page of this address may call the commands of page.json, and no other site may.
fn let_page(app: &AppHandle, home: &str) -> Result<(), Box<dyn std::error::Error>> {
    let page: serde_json::Value = serde_json::from_str(include_str!("page.json"))?;
    // (The page of a Bento on this PC comes from the app itself, so for Tauri it is a local one.)
    let here = home == local::HOME;
    let mut cap = tauri::ipc::CapabilityBuilder::new("page").local(here).window("*");
    if !here {
        cap = cap.remote(format!("{home}*"));
    }
    for p in page["permissions"].as_array().into_iter().flatten().filter_map(|p| p.as_str()) {
        cap = cap.permission(p);
    }
    app.add_capability(cap)?;
    Ok(())
}

// ------------------------------------------------------------------ start

fn main() {
    tauri::Builder::default()
        // One Bento: starting it again brings its window to the front.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // (Windows starting it a second time is not the person asking for the window.)
            if !args.iter().any(|a| a == tray::AUTOSTART_ARG) {
                tray::show(app);
            }
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![tray::AUTOSTART_ARG])))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .manage(update::Pending::default())
        .manage(hosting::Share::default())
        .register_asynchronous_uri_scheme_protocol(local::SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || responder.respond(ask_here(&app, request)));
        })
        .setup(|app| {
            taskbar::own_id(app.handle());
            let dev = dev_home();
            #[allow(unused_mut)]
            let mut browser_args = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection");
            #[cfg(debug_assertions)]
            {
                // Tests drive the page of a test build through this port (never in the real app).
                if let Ok(port) = std::env::var("HQ_DEV_CDP") {
                    if port.parse::<u16>().is_ok() {
                        browser_args.push_str(&format!(" --remote-debugging-port={port}"));
                    }
                }
            }
            let mut config = config::load(app.handle());
            let is_dev = dev.is_some();
            let (home, trouble) = dev.map(|d| (d, String::new())).unwrap_or_else(|| where_it_is(app.handle(), &mut config));
            let here = home == local::HOME;
            if !home.is_empty() {
                let_page(app.handle(), &home)?;
            }
            app.manage(Shell {
                dev: is_dev,
                home,
                trouble: Mutex::new(trouble),
                local: Arc::default(),
                config: Mutex::new(config),
                browser_args,
                closing: Mutex::default(),
                held: Mutex::default(),
                framed: Mutex::default(),
                restored: AtomicBool::new(false),
                quitting: AtomicBool::new(false),
                autostarted: tray::autostarted(),
                here: AtomicBool::new(false),
            });
            tray::sync(app.handle());
            let mut opens = false;
            if here {
                match hosting::open_at_start(app.handle()) {
                    Ok(()) => opens = true,
                    Err(why) => *app.state::<Shell>().trouble.lock().unwrap() = why,
                }
                local::start_clocks(app.state::<Shell>().local.clone());
            }
            // The first window goes to Bento by the local page (at once when the data is here); the
            // others follow it (window.rs).
            let first = window::first(app.handle());
            window::open(app.handle(), &first.label, Some(&first), !opens, tray::starts_quiet(app.handle()))?;
            if !here {
                window::connect(app.handle(), &first.label);
            }
            if opens {
                hosting::share_at_start(app.handle());
            }
            update::start(app.handle());
            taskbar::ask_at_start(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            let Some(w) = app.get_webview_window(window.label()).filter(|w| w.label() != GHOST) else { return };
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    window::remember(app, &w);
                    if tray::only_hides(app, &w) {
                        // Only into the tray: the page lives on and saves there. It saves at
                        // once what waited for a pause in the typing.
                        api.prevent_close();
                        let _ = w.eval("window.dispatchEvent(new Event('hq-flush'))");
                        tray::leave(app, &w);
                    } else if tray::save_then_leave(app, &w) {
                        // The Bento page saves what is not saved yet and then tells the app
                        // (win_close): the window stays until then (tray.rs).
                        api.prevent_close();
                    }
                }
                // Minimized by Windows (the taskbar, Win+Down): into the tray when that is on.
                WindowEvent::Resized(_) => {
                    if w.is_minimized().unwrap_or(false) && w.is_visible().unwrap_or(false) && tray::minimize_to_tray(app) {
                        tray::hide(app, &w);
                    }
                }
                // (Windows can end Bento without a word, when it shuts down.)
                WindowEvent::Focused(false) => window::remember(app, &w),
                WindowEvent::Destroyed => {}
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            win_minimize,
            win_toggle_maximize,
            win_is_maximized,
            win_is_shown,
            win_close,
            win_request_close,
            win_close_hold,
            win_close_cancel,
            win_attention,
            win_start_drag,
            tabs::win_new,
            tabs::win_focus,
            tabs::win_place,
            tabs::tab_over,
            tabs::tab_end,
            update_status,
            update_check,
            update_install,
            update_prefs,
            prefs_get,
            prefs_set,
            notify,
            notify_state,
            notify_settings,
            page_here,
            shell_retry,
            server::server_use,
            shell_trouble,
            shell_again,
            shell_releases,
            hosting::host_info,
            hosting::host_here,
            hosting::host_look,
            hosting::host_server,
            hosting::host_carried,
            hosting::host_ask,
            hosting::host_folder,
            hosting::host_show_folder,
            hosting::host_copy,
            hosting::host_last_copy,
            hosting::host_share,
            hosting::host_tailscale,
            hosting::host_answer,
            hosting::host_remove,
            hosting::host_prove,
        ])
        .build(tauri::generate_context!())
        .expect("Bento could not start")
        .run(|app, event| {
            // The window closed: a waiting update installs now, without a new start.
            if let RunEvent::ExitRequested { .. } = event {
                hosting::leave(app);
                update::install_on_exit(app);
            }
        });
}
