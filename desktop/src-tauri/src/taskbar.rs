//! Bento on the taskbar. "Add Bento to the taskbar" of the installer leaves a note
//! (windows/taskbar.nsh): only the app itself may ask Windows for it, while its window is in front,
//! and Windows asks the person then.

use std::time::Duration;

use tauri::AppHandle;

/// The id Windows knows Bento by, the one of its shortcut in the Start menu: before the first window.
pub fn own_id(app: &AppHandle) {
    #[cfg(windows)]
    {
        let id: Vec<u16> = app.config().identifier.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe { windows_sys::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID(id.as_ptr()) };
    }
    #[cfg(not(windows))]
    let _ = app;
}

/// The note of the installer: ask once a page of Bento is open and in front. It stays for the next
/// start when that does not come within ten minutes.
pub fn ask_at_start(app: &AppHandle) {
    use std::sync::atomic::Ordering;
    use tauri::Manager;

    let Some(note) = app.path().app_config_dir().ok().map(|d| d.join("taskbar.txt")).filter(|f| f.exists()) else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        for _ in 0..600 {
            std::thread::sleep(Duration::from_secs(1));
            let open = app.state::<crate::Shell>().here.load(Ordering::SeqCst);
            if open && crate::tabs::all(&app).iter().any(|w| w.is_focused().unwrap_or(false)) {
                let _ = std::fs::remove_file(&note);
                if !ask(&app) {
                    if let Some(w) = crate::tabs::any(&app) {
                        let _ = w.eval("window.dispatchEvent(new Event('hq-no-taskbar'))");
                    }
                }
                return;
            }
        }
    });
}

/// False: Windows does not take the question (its notifications are off, or a rule of the
/// organisation). It gets a few tries: a shortcut that is new in the Start menu takes a moment.
#[cfg(windows)]
fn ask(app: &AppHandle) -> bool {
    for _ in 0..5 {
        let (tell, said) = std::sync::mpsc::channel();
        // (Windows takes it only from the thread of the windows.)
        let _ = app.run_on_main_thread(move || {
            let _ = tell.send(question());
        });
        if let Ok(Some(asked)) = said.recv_timeout(Duration::from_secs(10)) {
            // (A no of the person is an answer too.)
            let _ = asked.join();
            return true;
        }
        std::thread::sleep(Duration::from_secs(3));
    }
    false
}

#[cfg(windows)]
fn question() -> Option<windows_future::IAsyncOperation<bool>> {
    let bar = windows::UI::Shell::TaskbarManager::GetDefault().ok()?;
    if !bar.IsPinningAllowed().ok()? {
        return None;
    }
    bar.RequestPinCurrentAppAsync().ok()
}

#[cfg(not(windows))]
fn ask(_app: &AppHandle) -> bool {
    false
}
