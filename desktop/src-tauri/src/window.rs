//! The Bento window. It first shows the local "connecting" page (offline/index.html); when
//! Bento can be reached, it goes there. The Windows title bar is off: the page
//! draws the title bar and the window buttons. While another site shows (the
//! sign-in pages of Cloudflare and Google), the Windows title bar is on, so the window can
//! always be moved and closed.

use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::Ordering;
use std::time::Duration;

use tauri::webview::NewWindowResponse;
use tauri::window::Color;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

use crate::config::{self, Place};
use crate::{Shell, BRIDGE_JS, MAIN};

/// The window that opens first: the first one of the last time.
pub fn first(app: &AppHandle) -> Place {
    let shell = app.state::<Shell>();
    let config = shell.config.lock().unwrap();
    config.windows.first().cloned().unwrap_or(Place { label: MAIN.into(), x: 0, y: 0, width: 0, height: 0, maximized: false })
}

/// Bento shows in the first window: the other windows of the last time open too.
pub fn restore(app: &AppHandle) {
    let shell = app.state::<Shell>();
    if shell.restored.swap(true, Ordering::SeqCst) {
        return;
    }
    let places = shell.config.lock().unwrap().windows.clone();
    let quiet = crate::tray::starts_quiet(app);
    let app = app.clone();
    // (Not in the command that says so: a window that is made there would wait for itself.)
    std::thread::spawn(move || {
        for p in places {
            if app.get_webview_window(&p.label).is_none() {
                let _ = open(&app, &p.label, Some(&p), false, quiet);
            }
        }
    });
}

/// A window of Bento. `by_local`: it shows the local page first (connecting), else it goes to Bento
/// at once. `quiet`: Windows started Bento, and it stays out of the way.
pub fn open(app: &AppHandle, label: &str, place: Option<&Place>, by_local: bool, quiet: bool) -> tauri::Result<WebviewWindow> {
    let shell = app.state::<Shell>();
    let to_tray = shell.config.lock().unwrap().minimize_to_tray;
    // Empty while no server was chosen: then the local page asks for one, and no site gets the bridge.
    let origin = Url::parse(&shell.home).map(|h| h.origin().ascii_serialization()).unwrap_or_default();
    let bridge = BRIDGE_JS.replace("__VERSION__", &app.package_info().version.to_string()).replace("__HOME__", &origin).replace("__LABEL__", label);
    let nav_app = app.clone();
    let nav_label = label.to_string();
    let url = match Url::parse(&shell.home) {
        Ok(home) if !by_local => WebviewUrl::External(home),
        _ => WebviewUrl::App("index.html".into()),
    };
    let win = WebviewWindowBuilder::new(app, label, url)
        .title("Bento")
        .inner_size(1440.0, 900.0)
        .min_inner_size(420.0, 320.0)
        .decorations(false)
        .visible(false)
        .background_color(Color(0x1d, 0x1d, 0x1d, 0xff))
        .additional_browser_args(&shell.browser_args)
        .initialization_script(bridge)
        // The page handles dropped images itself (HTML drag and drop).
        .disable_drag_drop_handler()
        .on_navigation(move |url| {
            frame_for(&nav_app, &nav_label, url);
            true
        })
        // A link that wants a new window opens in the normal browser.
        .on_new_window(move |url, _features| {
            open_in_browser(&url);
            NewWindowResponse::Deny
        })
        .build()?;

    if let Some(b) = place.filter(|b| b.width > 0 && on_a_screen(app, b)) {
        // Position first: on a screen with an other scale, Windows changes the size.
        let _ = win.set_position(PhysicalPosition::new(b.x, b.y));
        let _ = win.set_size(PhysicalSize::new(b.width, b.height));
    } else {
        let _ = win.center();
    }
    // Started by Windows with "Start minimized": the window stays out of the way. In the tray
    // when minimizing goes there (the page loads all the same), else minimized on the taskbar.
    // (Not shown yet: the full size is kept for the moment the window shows.)
    if place.is_some_and(|p| p.maximized) {
        let _ = win.maximize();
    }
    if quiet && to_tray {
        return Ok(win);
    }
    if quiet {
        // Minimized first, then shown: it comes up on the taskbar and not on the screen.
        let _ = win.minimize();
        let _ = win.show();
    } else {
        let _ = win.show();
        let _ = win.set_focus();
    }
    remember(app, &win);
    Ok(win)
}

/// The local page (offline/index.html): tauri://localhost or http://tauri.localhost.
pub fn is_local_page(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

/// The Windows title bar: off for Bento and the local page (they draw their own), on for every
/// other site.
fn frame_for(app: &AppHandle, label: &str, url: &Url) {
    if !matches!(url.scheme(), "http" | "https" | "tauri") {
        return;
    }
    let shell = app.state::<Shell>();
    let framed = !(is_local_page(url) || shell.is_home(url));
    {
        let mut list = shell.framed.lock().unwrap();
        if !(if framed { list.insert(label.into()) } else { list.remove(label) }) {
            return;
        }
    }
    // Not in this WebView2 callback: a style change waits for the event loop.
    let (app, label) = (app.clone(), label.to_string());
    std::thread::spawn(move || {
        if let Some(w) = app.get_webview_window(&label) {
            let _ = w.set_decorations(framed);
        }
    });
}

/// Can Bento be reached? (A TCP connection: the page itself is behind the sign-in.)
fn reachable(home: &Url) -> bool {
    let (Some(host), Some(port)) = (home.host_str(), home.port_or_known_default()) else { return false };
    let Ok(addrs) = (host, port).to_socket_addrs() else { return false };
    addrs.into_iter().any(|a| TcpStream::connect_timeout(&a, Duration::from_secs(4)).is_ok())
}

/// The folder of the data, in Windows.
pub fn open_folder(folder: &std::path::Path) {
    if folder.is_dir() {
        shell_open(&folder.to_string_lossy());
    }
}

/// In a thread: go to Bento when it can be reached, or when the webview kept its page (then it opens
/// without a connection: src/sw/sw.js); else the local page shows "cannot connect". (No server
/// chosen yet: the local page asks for it by itself.)
pub fn connect(app: &AppHandle, label: &str) {
    let (app, label) = (app.clone(), label.to_string());
    std::thread::spawn(move || {
        let Ok(home) = Url::parse(&app.state::<Shell>().home) else { return };
        // (On this PC it always can.)
        let ok = home.as_str() == crate::local::HOME || reachable(&home);
        let kept = app.state::<Shell>().config.lock().unwrap().kept;
        let Some(w) = app.get_webview_window(&label) else { return };
        // Right after the start the window still says about:blank: the local page is on its way.
        // (Until 1.19 that counted as another site: this gave up, and Bento came only when the
        // local page tried again after 20 seconds.)
        let blank = |w: &WebviewWindow| w.url().map(|u| u.scheme() == "about").unwrap_or(false);
        if ok || kept {
            // Bento or a sign-in page shows already: leave it.
            if !blank(&w) && !w.url().map(|u| is_local_page(&u)).unwrap_or(true) {
                return;
            }
            let shell = app.state::<Shell>();
            shell.here.store(false, Ordering::SeqCst);
            let _ = w.navigate(home);
            if ok {
                return;
            }
            // The kept page says that it is there (page_here). It does not when the browser data was
            // cleared: back to the local page, which tries again.
            for _ in 0..100 {
                std::thread::sleep(Duration::from_millis(100));
                if shell.here.load(Ordering::SeqCst) {
                    return;
                }
            }
            shell.config.lock().unwrap().kept = false;
            let _ = w.navigate(Url::parse("http://tauri.localhost/index.html").unwrap());
            std::thread::sleep(Duration::from_millis(1500));
            let _ = w.eval("window.hqOffline && window.hqOffline()");
        } else {
            // "Cannot connect" is a part of the local page: wait until it is there.
            for _ in 0..100 {
                if !blank(&w) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            if w.url().map(|u| is_local_page(&u)).unwrap_or(true) {
                let _ = w.eval("window.hqOffline && window.hqOffline()");
            }
        }
    });
}

fn on_a_screen(app: &AppHandle, b: &Place) -> bool {
    let Ok(monitors) = app.available_monitors() else { return true };
    // At least 100 x 30 pixels of the top of the window (its title bar) on a screen.
    monitors.iter().any(|m| {
        let p = m.position();
        let s = m.size();
        let left = b.x.max(p.x);
        let right = (b.x + b.width as i32).min(p.x + s.width as i32);
        let top = b.y.max(p.y);
        let bottom = (b.y + 50).min(p.y + s.height as i32);
        right - left >= 100 && bottom - top >= 30
    })
}

/// Where a window is: it opens there at the next start.
pub fn remember(app: &AppHandle, w: &WebviewWindow) {
    // (All that is asked of the window comes before the lock: from another thread it waits for the
    // thread of the windows, and that one may wait for the lock.)
    let small = w.is_minimized().unwrap_or(false) || !w.is_visible().unwrap_or(true);
    let maximized = w.is_maximized().unwrap_or(false);
    let place = w.outer_position().ok().zip(w.inner_size().ok());
    let shell = app.state::<Shell>();
    let mut config = shell.config.lock().unwrap();
    let was = config.windows.iter().position(|p| p.label == w.label());
    let mut now = was.map(|i| config.windows[i].clone()).unwrap_or(Place { label: w.label().into(), x: 0, y: 0, width: 0, height: 0, maximized: false });
    if !small {
        now.maximized = maximized;
    }
    // While it is maximized or minimized, the place to keep is the one from before.
    if let (false, false, Some((p, s))) = (now.maximized, small, place) {
        (now.x, now.y, now.width, now.height) = (p.x, p.y, s.width, s.height);
    }
    match was {
        Some(i) if config.windows[i] == now => return,
        Some(i) => config.windows[i] = now,
        None => config.windows.push(now),
    }
    config::save(app, &config);
}

/// A window that was closed while others stay: it does not come back at the next start.
pub fn forget(app: &AppHandle, label: &str) {
    let shell = app.state::<Shell>();
    let mut config = shell.config.lock().unwrap();
    config.windows.retain(|p| p.label != label);
    config::save(app, &config);
}

/// Open a web link in the normal browser.
pub fn open_in_browser(url: &Url) {
    if url.scheme() == "http" || url.scheme() == "https" {
        shell_open(url.as_str());
    }
}

/// The page of the Settings of Windows with the switches for notifications (notices.rs).
pub fn open_notification_settings() {
    shell_open("ms-settings:notifications");
}

/// Only an address or a folder this app made or checked: Windows opens whatever it is given.
fn shell_open(address: &str) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
        let (op, target) = (wide("open"), wide(address));
        unsafe {
            ShellExecuteW(std::ptr::null_mut(), op.as_ptr(), target.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL);
        }
    }
    #[cfg(not(windows))]
    let _ = address;
}

/// The icon of the window on the taskbar flashes a few times, also when the window is in front
/// (closing waits for a save that takes long: main.rs, win_attention).
pub fn flash(w: &WebviewWindow) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{FlashWindowEx, FLASHWINFO, FLASHW_ALL};
        if let Ok(hwnd) = w.hwnd() {
            let info = FLASHWINFO { cbSize: std::mem::size_of::<FLASHWINFO>() as u32, hwnd: hwnd.0 as _, dwFlags: FLASHW_ALL, uCount: 6, dwTimeout: 0 };
            unsafe {
                FlashWindowEx(&info);
            }
        }
    }
    #[cfg(not(windows))]
    let _ = w;
}
