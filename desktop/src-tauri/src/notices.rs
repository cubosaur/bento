//! Does Windows show the messages of Bento? Windows drops a message without a
//! word when they are off, and the plugin that sends it does not say so either: Bento reads the
//! switches of Windows (Settings, System, Notifications) where Windows keeps them. Only read,
//! never changed: turning them on is the person's (window.rs: open_notification_settings).

use tauri::AppHandle;

/// The switch at the top of that page of Windows (1 on, 0 off; not there: on).
const ALL: &str = r"Software\Microsoft\Windows\CurrentVersion\PushNotifications";
/// The switch of one app in the list under it, by the id its messages are sent with (the
/// identifier of tauri.conf.json).
const APPS: &str = r"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings";
/// Off by a rule of the organisation the PC belongs to.
const POLICY: &str = r"Software\Policies\Microsoft\Windows\CurrentVersion\PushNotifications";

/// "on", "off" (for all of Windows) or "app" (only for Bento), for the page (src/lib/notify.ts).
pub fn state(app: &AppHandle) -> &'static str {
    if number(ALL, "ToastEnabled") == Some(0) || number(POLICY, "NoToastApplicationNotification") == Some(1) {
        return "off";
    }
    let own = format!("{}\\{}", APPS, app.config().identifier);
    if number(&own, "Enabled") == Some(0) {
        return "app";
    }
    "on"
}

/// A number of the registry of this person; None when it is not there.
#[cfg(windows)]
fn number(key: &str, name: &str) -> Option<u32> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (key, name) = (wide(key), wide(name));
    let mut value: u32 = 0;
    let mut size: u32 = 4;
    let done = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            &mut value as *mut u32 as *mut std::ffi::c_void,
            &mut size,
        )
    };
    if done == 0 {
        Some(value)
    } else {
        None
    }
}

#[cfg(not(windows))]
fn number(_key: &str, _name: &str) -> Option<u32> {
    None
}
