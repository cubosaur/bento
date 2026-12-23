//! App updates: the versions of Bento on GitHub. Each one has a signed installer and an
//! update.json (Tauri updater format; .github/workflows/build.yml makes both). Nothing but the
//! question goes out: no cookie, and nothing about the person or their server.
//!
//! When the page asks (after sign-in, and when it sees a new Bento on the server) and every
//! hour, the app looks for a newer version and downloads it in the background. The page then
//! shows "Update". A click runs the installer without questions, and the installer starts Bento
//! again. Not clicked: the update installs when the window closes.
//!
//! Two switches of Settings, About say how (`set_prefs`): with automatic updates off the app
//! looks only when the person asks, and installs only on a click; without immediate updates it
//! asks for the weekly release (the one GitHub calls latest) and not for every version.
//!
//! Only installers signed with the update key are accepted (pubkey in tauri.conf.json).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};
use url::Url;

use crate::{tabs, Shell};

/// The weekly release, and every version as soon as it is out (the release `next` always has the files
/// of the newest one: scripts/releases.mjs).
const WEEKLY: &str = "https://github.com/cubosaur/bento/releases/latest/download/update.json";
const EVERY: &str = "https://github.com/cubosaur/bento/releases/download/next/update.json";
/// The versions of Bento, for a person.
pub const RELEASES: &str = "https://github.com/cubosaur/bento/releases/latest";

/// A downloaded update, held until the person clicks "Update" or closes Bento.
#[derive(Default)]
pub struct Pending {
    update: Mutex<Option<(Update, Vec<u8>)>>,
    checking: AtomicBool,
    last_check: Mutex<Option<Instant>>,
}

/// Check now, unless a check runs, an update waits, or the last check was less than
/// `min_gap` ago. Runs in its own thread.
pub fn check_soon(app: &AppHandle, min_gap: Duration) {
    let pending = app.state::<Pending>();
    if pending.update.lock().unwrap().is_some() {
        return;
    }
    {
        let mut last = pending.last_check.lock().unwrap();
        if last.is_some_and(|t| t.elapsed() < min_gap) {
            return;
        }
        *last = Some(Instant::now());
    }
    if pending.checking.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        // Offline, signed out, or no update on the server: keep the installed version.
        if let Err(e) = tauri::async_runtime::block_on(check(&app)) {
            eprintln!("update check: {e}");
        }
        app.state::<Pending>().checking.store(false, Ordering::SeqCst);
    });
}

/// Hourly checks for a PC that stays on (the first check comes from the page).
pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(60 * 60));
        if prefs(&app).0 {
            check_soon(&app, Duration::from_secs(5 * 60));
        }
    });
}

/// Does the app look by itself, and does it take every version?
fn prefs(app: &AppHandle) -> (bool, bool) {
    let shell = app.state::<Shell>();
    let config = shell.config.lock().unwrap();
    (!config.updates_off, config.updates_now)
}

/// The page tells what the person picked, at its start and when it changes. An update that
/// waits goes when it would not have been taken now, and the next check runs at once.
pub fn set_prefs(app: &AppHandle, auto: bool, now: bool) {
    let was = prefs(app);
    if was == (auto, now) {
        return;
    }
    {
        let shell = app.state::<Shell>();
        let mut config = shell.config.lock().unwrap();
        config.updates_off = !auto;
        config.updates_now = now;
        crate::config::save(app, &config);
    }
    let pending = app.state::<Pending>();
    if !auto || (was.1 && !now) {
        *pending.update.lock().unwrap() = None;
    }
    *pending.last_check.lock().unwrap() = None;
}

/// Where to ask. A test build asks nobody, but for a test (HQ_DEV_FEED).
fn feed(every: bool) -> Option<Url> {
    if cfg!(debug_assertions) {
        return Url::parse(&std::env::var("HQ_DEV_FEED").ok()?).ok();
    }
    Url::parse(if every { EVERY } else { WEEKLY }).ok()
}

async fn check(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let picked = prefs(app);
    let Some(feed) = feed(picked.1) else { return Ok(()) };
    let updater = app.updater_builder().endpoints(vec![feed])?.timeout(Duration::from_secs(300)).build()?;
    let Some(update) = updater.check().await? else { return Ok(()) };
    let bytes = update.download(|_, _| {}, || {}).await?;
    // A switch moved while this was downloaded: the next check asks again.
    if prefs(app) != picked {
        return Ok(());
    }
    let version = update.version.clone();
    eprintln!("update ready: {version} ({} bytes)", bytes.len());
    *app.state::<Pending>().update.lock().unwrap() = Some((update, bytes));
    notify(app, &version);
    Ok(())
}

/// Tell the page: it shows the "Update" button.
fn notify(app: &AppHandle, version: &str) {
    let detail = serde_json::to_string(version).unwrap_or_else(|_| "\"\"".into());
    let js = format!("window.dispatchEvent(new CustomEvent('hq-app-update', {{ detail: {detail} }}))");
    for w in tabs::all(app) {
        let _ = w.eval(&js);
    }
}

/// The version of a downloaded update, for a page that loads after the notice.
pub fn ready_version(app: &AppHandle) -> Option<String> {
    app.state::<Pending>().update.lock().unwrap().as_ref().map(|(u, _)| u.version.clone())
}

/// "Update": install and start again. Does not return on success (the app exits and the
/// installer runs).
pub fn install_now(app: &AppHandle) -> Result<(), String> {
    let Some((update, bytes)) = app.state::<Pending>().update.lock().unwrap().take() else {
        return Err("No update is ready.".into());
    };
    for w in tabs::all(app) {
        crate::window::remember(app, &w);
    }
    update.install(bytes).map_err(|e| format!("Could not install the update: {e}"))
}

/// The window closed: install a waiting update without starting Bento again. (Not with automatic
/// updates off: the person looked for it, and did not click Update.)
pub fn install_on_exit(app: &AppHandle) {
    if !prefs(app).0 {
        return;
    }
    if let Some((update, bytes)) = app.state::<Pending>().update.lock().unwrap().take() {
        let _ = update.restart_after_install(false).install(bytes);
    }
}
