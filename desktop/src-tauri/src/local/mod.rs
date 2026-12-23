//! "On this PC": Bento without a server on the internet. The code of the server (worker/, the same
//! that runs at Cloudflare) runs inside this app, in a small JavaScript engine (engine.rs), with a
//! file for the data and a folder for the pictures (store.rs). The windows ask it through a protocol
//! of the app (http://bento.localhost): no port is open for it, so nothing else on this PC or in the
//! network can ask. Other devices of the person get a door of their own, only when it is turned on
//! (devices.rs).

pub mod crypto;
pub mod devices;
pub mod engine;
pub mod store;
pub mod tailscale;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};

use engine::Engine;
use store::{Store, Why};

/// The page of a Bento on this PC.
pub const HOME: &str = "http://bento.localhost/";
pub const SCHEME: &str = "bento";
/// The two clocks of the server (wrangler.jsonc).
const NIGHTLY: &str = "0 3 * * *";
const HOURLY: &str = "17 * * * *";

pub struct Ask {
    pub method: String,
    /// The whole address, with what is behind the "?".
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
    /// Another device asks (devices.rs), not a window of this app.
    pub device: bool,
}

pub struct Answer {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Answer {
    pub fn text(status: u16, kind: &str, body: impl Into<Vec<u8>>) -> Self {
        Answer { status, headers: vec![("Content-Type".into(), kind.into()), ("Cache-Control".into(), "no-store".into())], body: body.into() }
    }
    pub fn json(status: u16, body: serde_json::Value) -> Self {
        Self::text(status, "application/json", body.to_string())
    }
}

/// The server that runs in this app, once "On this PC" is chosen.
pub struct Local {
    pub store: Arc<Store>,
    engine: Engine,
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

impl Local {
    /// Opens the data in this folder (it is made when there is none).
    pub fn open(folder: &Path) -> Result<Self, Why> {
        let store = Arc::new(Store::open(folder)?);
        let engine = Engine::start(store.clone()).map_err(Why::Broken)?;
        Ok(Local { store, engine })
    }

    /// One question of a page. Blocks until it is answered: never on the thread of the windows.
    pub fn ask(&self, app: &AppHandle, ask: Ask) -> Answer {
        let path = path_of(&ask.url);
        if path.starts_with("/api/") {
            return self.engine.ask(ask);
        }
        if ask.method != "GET" && ask.method != "HEAD" {
            return Answer::text(405, "text/plain", "not allowed");
        }
        file_of_page(app, &path)
    }

    /// Runs what the server does by the clock: the copy of the night, and Garmin every hour.
    pub fn clock(&self, cron: &str) -> Result<(), String> {
        self.engine.clock(cron)
    }
}

pub fn path_of(url: &str) -> String {
    url::Url::parse(url).map(|u| u.path().to_string()).unwrap_or_else(|_| "/".into())
}

/// A file of the page (scripts/desktop-web.mjs puts the page into the app under app/). As the Worker
/// answers: an address that is no file is the page itself, but a file of a build that is not there
/// is "not found".
fn file_of_page(app: &AppHandle, path: &str) -> Answer {
    let name = if path == "/" { "/index.html" } else { path };
    let of_build = name.starts_with("/assets/") || name.starts_with("/ocr/");
    let file = format!("app{name}");
    // (Asked for a file it does not have, the resolver gives the local page under that name.)
    let known = app.asset_resolver().iter().any(|(key, _)| key.trim_start_matches('/') == file);
    let found = known.then(|| app.asset_resolver().get(file)).flatten();
    let (asset, page) = match found {
        Some(a) => (a, name.ends_with(".html")),
        None if of_build => return Answer::text(404, "text/plain; charset=utf-8", "Not found"),
        None => match app.asset_resolver().get("app/index.html".into()) {
            Some(a) => (a, true),
            None => return Answer::text(500, "text/plain; charset=utf-8", "The page is missing in this app."),
        },
    };
    let cache = match name {
        _ if page => "no-cache",
        n if n.starts_with("/assets/") => "private, max-age=31536000, immutable",
        n if n.starts_with("/ocr/") => "private, max-age=86400",
        _ => "no-cache",
    };
    Answer { status: 200, headers: vec![("Content-Type".into(), asset.mime_type), ("Cache-Control".into(), cache.into()), ("X-Content-Type-Options".into(), "nosniff".into())], body: asset.bytes }
}

/// Where the data goes when the person picked nothing else.
pub fn usual_folder(app: &AppHandle) -> PathBuf {
    // (A test build keeps away from the data of the person.)
    #[cfg(debug_assertions)]
    if let Some(dir) = std::env::var_os("HQ_DEV_DATA") {
        return PathBuf::from(dir);
    }
    app.path().document_dir().or_else(|_| app.path().app_data_dir()).unwrap_or_default().join("Bento")
}

/// The clocks of the server, while Bento runs. The copy of the night is made at the first look after
/// three in the morning, so also in the morning when the PC was off.
pub fn start_clocks(local: Arc<Mutex<Option<Arc<Local>>>>) {
    std::thread::spawn(move || {
        let mut hour = 0;
        loop {
            std::thread::sleep(Duration::from_secs(60));
            let Some(l) = local.lock().unwrap().clone() else { continue };
            if l.store.copy_is_due() {
                if let Err(e) = l.clock(NIGHTLY) {
                    eprintln!("the copy of the night failed: {e}");
                    // (Not every minute.)
                    std::thread::sleep(Duration::from_secs(15 * 60));
                }
            }
            hour += 1;
            if hour >= 60 {
                hour = 0;
                if let Err(e) = l.clock(HOURLY) {
                    eprintln!("the hourly reading failed: {e}");
                }
            }
        }
    });
}
