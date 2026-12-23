//! Settings of the app on this PC: where the data is (hosting.rs), which server it shows (server.rs), where the window was, and
//! how it starts and closes (tray.rs). "Start with Windows" is not here: it is an entry of
//! Windows itself. File: %APPDATA%\<identifier>\config.json. The sign-in is in the browser data
//! of the app (%LOCALAPPDATA%\<identifier>).

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::local::devices::Device;

/// Window place in physical pixels (until 2.0 there was one window).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// A window by its name, and where it is (in physical pixels).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Place {
    pub label: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    /// The address of the server, "https://bento.example.com/". None: not chosen yet.
    pub server: Option<String>,
    /// The browser data of the app has the page of that server: it opens without a connection.
    pub kept: bool,
    /// The data of Bento is on this PC (local/), not at `server`.
    pub on_this_pc: bool,
    /// Its folder, when it is not the usual one.
    pub folder: Option<String>,
    /// "Use Bento on my other devices", and the ones that were let in (local/devices.rs).
    pub share: bool,
    pub devices: Vec<Device>,
    /// The person moves, and their data comes along: "out" of this PC or "in" (hosting.rs).
    pub carry: Option<String>,
    /// The windows that are open: they come back at the next start, with their tabs.
    pub windows: Vec<Place>,
    #[serde(skip_serializing)]
    pub bounds: Option<Bounds>,
    #[serde(skip_serializing)]
    pub maximized: bool,
    /// Started with Windows: the window stays out of the way (Settings, Startup & window).
    pub start_minimized: bool,
    /// Minimizing puts the window in the tray (next to the clock), not on the taskbar.
    pub minimize_to_tray: bool,
    /// Closing the window keeps Bento running in the tray.
    pub close_to_tray: bool,
    /// Settings, About: automatic updates are off (update.rs).
    pub updates_off: bool,
    /// Every version as soon as it is out, not only the weekly release.
    pub updates_now: bool,
}

fn dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok()
}

pub fn load(app: &AppHandle) -> Config {
    dir(app)
        .and_then(|d| fs::read_to_string(d.join("config.json")).ok())
        .and_then(|text| serde_json::from_str::<Config>(&text).ok())
        .map(|mut c| {
            if let (true, Some(b)) = (c.windows.is_empty(), c.bounds) {
                c.windows.push(Place { label: crate::MAIN.into(), x: b.x, y: b.y, width: b.width, height: b.height, maximized: c.maximized });
            }
            c
        })
        .unwrap_or_default()
}

/// What the person picked in the installer (windows/where.nsh writes it), once: "pc" or an address.
pub fn picked_at_install(app: &AppHandle) -> Option<String> {
    let file = dir(app)?.join("first.txt");
    let text = fs::read_to_string(&file).ok()?;
    let _ = fs::remove_file(&file);
    let text = text.trim().to_string();
    (!text.is_empty()).then_some(text)
}

pub fn save(app: &AppHandle, config: &Config) {
    // Not important if this fails: the next start uses the defaults.
    let Some(dir) = dir(app) else { return };
    let _ = fs::create_dir_all(&dir);
    if let Ok(text) = serde_json::to_string_pretty(config) {
        let tmp = dir.join("config.json.tmp");
        if fs::write(&tmp, text).is_ok() {
            let _ = fs::rename(&tmp, dir.join("config.json"));
        }
    }
}
