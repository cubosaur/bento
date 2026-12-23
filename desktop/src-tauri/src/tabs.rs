//! Several windows of Bento, and tabs that go from one to the other. Each window is one page that
//! draws its own tabs (src/lib/tabs.ts); the app only knows the windows: it opens one, says which
//! window of Bento is under the pointer while a tab is dragged, and shows the card that follows the
//! pointer outside of the window (offline/ghost.html), which a page cannot draw there.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::window::Color;
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::config::Place;
use crate::{window, Shell, GHOST};

/// The windows of Bento (without the card of a drag).
pub fn all(app: &AppHandle) -> Vec<WebviewWindow> {
    app.webview_windows().into_values().filter(|w| w.label() != GHOST).collect()
}

/// Does another window stay when this one closes?
pub fn others(app: &AppHandle, label: &str) -> bool {
    let shell = app.state::<Shell>();
    let closing = shell.closing.lock().unwrap();
    all(app).iter().any(|w| w.label() != label && !closing.contains(w.label()))
}

/// The window for a question that any of them can answer: the one in front, else the first.
pub fn any(app: &AppHandle) -> Option<WebviewWindow> {
    let all = all(app);
    all.iter().find(|w| w.is_focused().unwrap_or(false)).or_else(|| all.iter().find(|w| w.label() == crate::MAIN)).or_else(|| all.first()).cloned()
}

/// A name the page made up for a window ("w3k9x2").
fn is_label(label: &str) -> bool {
    label != GHOST && !label.is_empty() && label.len() <= 24 && label.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
}

/// A point of a window of Bento: which one, and where in it (in pixels of its page).
#[derive(Serialize, Clone, Debug)]
pub struct Over {
    label: String,
    x: f64,
    y: f64,
}

/// What the card says.
#[derive(Deserialize, Serialize)]
pub struct Card {
    title: String,
    /// The inside of the svg of its icon.
    icon: String,
    note: String,
    light: bool,
}

/// The screen point of a point of the page (in pixels of the screen, from the corner of the page).
fn on_screen(w: &WebviewWindow, x: f64, y: f64) -> Option<(i32, i32)> {
    let p = w.inner_position().ok()?;
    Some((p.x + x.round() as i32, p.y + y.round() as i32))
}

/// Another window for the page. `place`: where it was; `at`: under the pointer, as a tab that was
/// dropped there; neither: a little lower and to the right of the one that asks. (Async: a window
/// that is made on the thread of the windows would wait for itself.)
#[tauri::command]
pub async fn win_new(app: AppHandle, window: WebviewWindow, label: String, place: Option<Place>, at: Option<(f64, f64)>) -> Result<(), String> {
    if !is_label(&label) || app.get_webview_window(&label).is_some() || all(&app).len() >= 30 {
        return Err("no such window".into());
    }
    let scale = window.scale_factor().unwrap_or(1.0);
    let place = place.unwrap_or_else(|| {
        let size = window.inner_size().unwrap_or_default();
        let at = at.and_then(|(x, y)| on_screen(&window, x, y));
        let (x, y) = match at {
            // The pointer holds the tab where it held it before.
            Some((x, y)) => (x - (100.0 * scale) as i32, y - (18.0 * scale) as i32),
            None => window.outer_position().map(|p| (p.x + (36.0 * scale) as i32, p.y + (36.0 * scale) as i32)).unwrap_or((60, 60)),
        };
        // (A window that fills its screen gives a smaller one.)
        let full = window.is_maximized().unwrap_or(false);
        let part = |n: u32| if full { n * 2 / 3 } else { n };
        Place { label: label.clone(), x, y, width: part(size.width), height: part(size.height), maximized: false }
    });
    window::open(&app, &label, Some(&place), false, false).map(|_| ()).map_err(|e| e.to_string())
}

/// This window in front.
#[tauri::command]
pub fn win_focus(window: WebviewWindow) {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

/// Where this window is, for when it is opened again.
#[tauri::command]
pub fn win_place(app: AppHandle, window: WebviewWindow) -> Option<Place> {
    window::remember(&app, &window);
    let shell = app.state::<Shell>();
    let config = shell.config.lock().unwrap();
    config.windows.iter().find(|p| p.label == window.label()).cloned()
}

/// While a tab is dragged: which window of Bento is under the pointer? With a `card` and the
/// pointer outside of this window, the card follows it.
#[tauri::command]
pub async fn tab_over(app: AppHandle, window: WebviewWindow, x: f64, y: f64, card: Option<Card>) -> Option<Over> {
    let at = on_screen(&window, x, y)?;
    let over = under(&app, at, None);
    match card {
        Some(card) if over.as_ref().map(|o| o.label.as_str()) != Some(window.label()) => ghost(&app, at, &card),
        _ => hide_ghost(&app),
    }
    over
}

/// The drag is over.
#[tauri::command]
pub fn tab_end(app: AppHandle) {
    hide_ghost(&app);
}

fn hide_ghost(app: &AppHandle) {
    if let Some(g) = app.get_webview_window(GHOST) {
        let _ = g.hide();
    }
}

/// The card goes for good (the last window closes: it must not keep Bento running).
pub fn drop_ghost(app: &AppHandle) {
    if let Some(g) = app.get_webview_window(GHOST) {
        let _ = g.destroy();
    }
}

fn ghost(app: &AppHandle, at: (i32, i32), card: &Card) {
    let g = match app.get_webview_window(GHOST) {
        Some(g) => g,
        None => {
            let args = app.state::<Shell>().browser_args.clone();
            let made = WebviewWindowBuilder::new(app, GHOST, WebviewUrl::App("ghost.html".into()))
                .title("Bento")
                .inner_size(240.0, 72.0)
                .decorations(false)
                .transparent(true)
                .background_color(Color(0, 0, 0, 0))
                .shadow(false)
                .resizable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .focused(false)
                .focusable(false)
                .visible(false)
                .additional_browser_args(&args)
                .build();
            match made {
                Ok(g) => {
                    let _ = g.set_ignore_cursor_events(true);
                    g
                }
                Err(_) => return,
            }
        }
    };
    let scale = g.scale_factor().unwrap_or(1.0);
    let _ = g.set_position(PhysicalPosition::new(at.0 - (100.0 * scale) as i32, at.1 - (18.0 * scale) as i32));
    if let Ok(text) = serde_json::to_string(card) {
        // (Kept in the page until its script is there.)
        let _ = g.eval(format!("window.card = {text}; window.showCard && window.showCard()"));
    }
    if !g.is_visible().unwrap_or(false) {
        let _ = g.show();
    }
}

/// The window of Bento at this point of the screen, when no other program covers it there.
#[cfg(windows)]
pub fn under(app: &AppHandle, at: (i32, i32), skip: Option<&str>) -> Option<Over> {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowLongW, GetWindowRect, IsIconic, IsWindowVisible, GWL_EXSTYLE, WS_EX_TRANSPARENT};

    struct Look {
        at: (i32, i32),
        skip: Vec<isize>,
        found: isize,
    }
    // From the front to the back: the first one that is there ends it.
    unsafe extern "system" fn each(hwnd: HWND, data: LPARAM) -> i32 {
        let look = &mut *(data as *mut Look);
        if look.skip.contains(&(hwnd as isize)) || IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return 1;
        }
        if GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TRANSPARENT != 0 {
            return 1;
        }
        let mut cloaked: u32 = 0;
        DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED as u32, &mut cloaked as *mut u32 as _, 4);
        let mut r: RECT = std::mem::zeroed();
        if cloaked != 0 || GetWindowRect(hwnd, &mut r) == 0 {
            return 1;
        }
        let (x, y) = look.at;
        if x < r.left || x >= r.right || y < r.top || y >= r.bottom {
            return 1;
        }
        look.found = hwnd as isize;
        0
    }

    let hwnd = |w: &WebviewWindow| w.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    let mut look = Look { at, skip: Vec::new(), found: 0 };
    for w in app.webview_windows().values() {
        if w.label() == GHOST || Some(w.label()) == skip {
            look.skip.push(hwnd(w));
        }
    }
    unsafe {
        EnumWindows(Some(each), &mut look as *mut Look as LPARAM);
    }
    let w = all(app).into_iter().find(|w| look.found != 0 && hwnd(w) == look.found)?;
    let p = w.inner_position().ok()?;
    let scale = w.scale_factor().unwrap_or(1.0);
    Some(Over { label: w.label().to_string(), x: f64::from(at.0 - p.x) / scale, y: f64::from(at.1 - p.y) / scale })
}
#[cfg(not(windows))]
pub fn under(_app: &AppHandle, _at: (i32, i32), _skip: Option<&str>) -> Option<Over> {
    None
}

/// The title bar of the page is this high (src/styles/app.css: --bar-h), in its pixels.
const BAR: f64 = 38.0;

/// Windows moves the window now, by its own rules (it snaps to the edges). `join`: it has only one
/// tab and is held by it: let go over the title bar of another window of Bento, the tab goes there.
/// Windows says nothing of that move to the page, so the app looks while the button is down.
pub fn watch_move(app: &AppHandle, w: &WebviewWindow) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE, VK_LBUTTON, VK_RBUTTON};
        let (app, w) = (app.clone(), w.clone());
        std::thread::spawn(move || {
            let down = |key: u16| unsafe { GetAsyncKeyState(i32::from(key)) as u16 & 0x8000 != 0 };
            let tell = |label: &str, x: Option<f64>| {
                if let Some(t) = app.get_webview_window(label) {
                    let x = x.map(|x| x.to_string()).unwrap_or_else(|| "null".into());
                    let _ = t.eval(format!("window.dispatchEvent(new CustomEvent('hq-tab-over', {{ detail: {x} }}))"));
                }
            };
            let from = w.outer_position().ok();
            let mut last: Option<Over> = None;
            let mut escaped = false;
            std::thread::sleep(Duration::from_millis(30));
            while down(VK_LBUTTON) || down(VK_RBUTTON) {
                escaped |= down(VK_ESCAPE);
                let now = app.cursor_position().ok().and_then(|p| under(&app, (p.x as i32, p.y as i32), Some(w.label()))).filter(|o| o.y >= 0.0 && o.y < BAR);
                if let Some(l) = &last {
                    if now.as_ref().map(|n| &n.label) != Some(&l.label) {
                        tell(&l.label, None);
                    }
                }
                if let Some(n) = &now {
                    tell(&n.label, Some(n.x));
                }
                last = now;
                std::thread::sleep(Duration::from_millis(30));
            }
            let Some(over) = last else { return };
            tell(&over.label, None);
            // (A click that did not move the window is none of this.)
            if escaped || w.outer_position().ok() == from {
                return;
            }
            if let Ok(detail) = serde_json::to_string(&over) {
                let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('hq-tab-join', {{ detail: {detail} }}))"));
            }
        });
    }
    #[cfg(not(windows))]
    let _ = (app, w);
}

#[cfg(test)]
mod tests {
    use super::is_label;

    #[test]
    fn labels() {
        assert!(is_label("main") && is_label("w3k9x2"));
        assert!(!is_label("") && !is_label("ghost") && !is_label("a b") && !is_label("../x") && !is_label(&"a".repeat(25)));
    }
}
