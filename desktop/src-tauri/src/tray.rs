//! How Bento starts and where its window goes (Settings, Startup & window; version 1.11).
//!
//! - Start with Windows: an entry of Windows for this person (the Run key), made and removed by
//!   tauri-plugin-autostart. Windows then starts Bento with `--autostart`.
//! - Start minimized: only after such a start, the window stays out of the way: in the tray
//!   when "Minimize to tray" is on, else minimized on the taskbar.
//! - Minimize to tray: a minimized window is hidden, and the icon next to the clock brings it back.
//! - Keep running when closed: closing hides the window the same way; the page stays loaded, so
//!   Bento opens at once. "Quit Bento" in the menu of the tray icon closes it for good.
//!
//! The tray icon shows only while one of the two tray options is on.

use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Serialize;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;

use crate::{config, tabs, Shell};

const TRAY: &str = "bento";
/// Windows starts Bento with this when "Start with Windows" is on.
pub const AUTOSTART_ARG: &str = "--autostart";

/// What Settings shows (src/lib/desktop.ts: DesktopPrefs).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prefs {
    autostart: bool,
    start_minimized: bool,
    minimize_to_tray: bool,
    close_to_tray: bool,
}

pub fn prefs(app: &AppHandle) -> Prefs {
    let shell = app.state::<Shell>();
    let config = shell.config.lock().unwrap();
    Prefs {
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        start_minimized: config.start_minimized,
        minimize_to_tray: config.minimize_to_tray,
        close_to_tray: config.close_to_tray,
    }
}

pub fn set_pref(app: &AppHandle, key: &str, value: bool) -> Result<Prefs, String> {
    if key == "autostart" {
        let auto = app.autolaunch();
        let done = if value { auto.enable() } else { auto.disable() };
        // Off when it was not on: nothing to remove.
        if let Err(e) = done {
            if value || auto.is_enabled().unwrap_or(false) {
                return Err(format!("Windows did not take the change: {e}"));
            }
        }
    } else {
        let shell = app.state::<Shell>();
        let mut config = shell.config.lock().unwrap();
        match key {
            "startMinimized" => config.start_minimized = value,
            "minimizeToTray" => config.minimize_to_tray = value,
            "closeToTray" => config.close_to_tray = value,
            _ => return Err(format!("No such option: {key}")),
        }
        config::save(app, &config);
    }
    sync(app);
    Ok(prefs(app))
}

/// Does a window that leaves the screen go to the tray?
pub fn minimize_to_tray(app: &AppHandle) -> bool {
    app.state::<Shell>().config.lock().unwrap().minimize_to_tray
}

/// Does closing the window only hide it ("Keep running when closed" is on, and it is not Quit)?
pub fn keeps_running(app: &AppHandle) -> bool {
    let shell = app.state::<Shell>();
    let on = shell.config.lock().unwrap().close_to_tray;
    on && !shell.quitting.load(Ordering::SeqCst)
}

/// Does closing this window only hide it? The last one that is open, when Bento keeps running.
pub fn only_hides(app: &AppHandle, w: &WebviewWindow) -> bool {
    keeps_running(app) && !tabs::others(app, w.label())
}

/// Windows started Bento, and its windows stay out of the way ("Start minimized").
pub fn starts_quiet(app: &AppHandle) -> bool {
    let shell = app.state::<Shell>();
    let on = shell.config.lock().unwrap().start_minimized;
    shell.autostarted && on
}

/// Show the tray icon while a tray option is on (it is made the first time it is needed).
pub fn sync(app: &AppHandle) {
    let wanted = {
        let shell = app.state::<Shell>();
        let config = shell.config.lock().unwrap();
        config.minimize_to_tray || config.close_to_tray
    };
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.set_visible(wanted);
        // No tray icon any more: a window that was hidden in it comes back.
        if !wanted {
            show(app);
        }
        return;
    }
    if wanted {
        if let Err(e) = build(app) {
            eprintln!("tray icon: {e}");
        }
    }
}

fn build(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Bento", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Bento", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id(TRAY)
        .tooltip("Bento")
        .menu(&menu)
        // A click brings the window back; the menu is for the right button.
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show(app),
            "quit" => quit_app(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// The windows, back on the screen; the one that was in front last comes up.
pub fn show(app: &AppHandle) {
    let front = tabs::any(app);
    for w in tabs::all(app) {
        if !w.is_visible().unwrap_or(true) {
            let _ = w.show();
            let _ = w.unminimize();
        }
    }
    if let Some(w) = front {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// The window goes into the tray: hidden, Bento keeps running.
pub fn hide(app: &AppHandle, w: &WebviewWindow) {
    crate::window::remember(app, w);
    // The tray icon must be there, or the window could not come back.
    sync(app);
    if app.tray_by_id(TRAY).is_some() {
        let _ = w.hide();
    } else {
        let _ = w.minimize();
    }
}

/// The page saved what was not saved (or the person said to close anyway): the window goes.
/// Into the tray when "Keep running when closed" is on, else it closes and Bento ends.
pub fn leave(app: &AppHandle, w: &WebviewWindow) {
    let shell = app.state::<Shell>();
    shell.held.lock().unwrap().remove(w.label());
    if only_hides(app, w) {
        shell.closing.lock().unwrap().remove(w.label());
        hide(app, w);
        return;
    }
    shell.closing.lock().unwrap().insert(w.label().into());
    crate::window::remember(app, w);
    if !tabs::others(app, w.label()) {
        // The last one: the card of a drag must not keep Bento running.
        tabs::drop_ghost(app);
    } else if !shell.quitting.load(Ordering::SeqCst) {
        crate::window::forget(app, w.label());
    }
    shell.framed.lock().unwrap().remove(w.label());
    let _ = w.destroy();
    shell.closing.lock().unwrap().remove(w.label());
}

/// Close was asked for (the close button, Alt+F4, Quit in the tray). True: the page of Bento
/// shows and now saves; the window stays until the page calls win_close, which it does when
/// all is saved. The app waits as long as that takes: after five seconds the page warns, and
/// the person closes anyway or keeps Bento open (src/lib/desktop.ts). Only a page that does
/// not answer within three seconds (win_close_hold) is closed without it. False: nothing to
/// wait for.
pub fn save_then_leave(app: &AppHandle, w: &WebviewWindow) -> bool {
    let shell = app.state::<Shell>();
    let on_page = w.url().map(|u| shell.is_home(&u)).unwrap_or(false);
    if !on_page {
        return false;
    }
    // (Others stay: the tabs of this one can be brought back. Else it comes back at the next start.)
    let one = tabs::others(app, w.label()) && !shell.quitting.load(Ordering::SeqCst);
    if !shell.closing.lock().unwrap().insert(w.label().into()) {
        // Asked again while the page saves: the page still has the close.
        return shell.held.lock().unwrap().contains(w.label());
    }
    shell.held.lock().unwrap().remove(w.label());
    let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('hq-close', {{ detail: '{}' }}))", if one { "one" } else { "all" }));
    let (app, w) = (app.clone(), w.clone());
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        // The page did not answer: go now.
        let shell = app.state::<Shell>();
        let waits = shell.closing.lock().unwrap().contains(w.label()) && !shell.held.lock().unwrap().contains(w.label());
        if waits && app.get_webview_window(w.label()).is_some() {
            leave(&app, &w);
        }
    });
    true
}

/// "Quit Bento" in the tray: close for good, also when closing keeps Bento in the tray.
fn quit_app(app: &AppHandle) {
    app.state::<Shell>().quitting.store(true, Ordering::SeqCst);
    let all = tabs::all(app);
    if all.is_empty() {
        app.exit(0);
    }
    for w in all {
        if !save_then_leave(app, &w) {
            leave(app, &w);
        }
    }
}

/// Windows started Bento (not the person)?
pub fn autostarted() -> bool {
    std::env::args().any(|a| a == AUTOSTART_ARG)
}
