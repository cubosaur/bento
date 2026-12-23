//! "Use Bento on my other devices": the door for the person's phone and other PCs, only while that is
//! turned on. This PC answers on an address that only it can reach (127.0.0.1), and Tailscale
//! (tailscale.rs) leads the person's own devices there, over https.
//!
//! Tailscale alone lets nobody in: a network of it can have other people in it. Each device needs a
//! key of its own. It gets one once: it shows four numbers, this PC shows the same ones, and the
//! person says yes here. Without a key there is only the page that asks for one (join.html).

use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tiny_http::{Header, Method, Request, Response, Server};

use super::{crypto, now_ms, Answer, Ask};
use crate::{config, tabs, Shell};

const COOKIE: &str = "bento-device";
const JOIN_PAGE: &str = include_str!("join.html");
/// A request to join waits this long for the person.
const WAIT: Duration = Duration::from_secs(180);
const MOST_WAITING: usize = 3;
/// The largest thing a device can send: a picture (worker/index.ts: MAX_IMAGE), or many weeks.
const MOST_BYTES: u64 = 24 * 1024 * 1024;

/// A device that was let in (config.json). Its key is not here, only what it adds up to.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    /// "phone" or "desktop": its icon.
    pub kind: String,
    pub key: String,
    pub added: u64,
    pub seen: u64,
}

struct Asking {
    id: String,
    key: String,
    code: String,
    name: String,
    kind: String,
    since: Instant,
    /// What the person said.
    said: Option<bool>,
}

/// The door while it is open.
pub struct Door {
    server: Arc<Server>,
    pub port: u16,
    /// The name this PC has in the network of Tailscale; only questions for it are answered (a page
    /// of the internet cannot lead a browser here under a name of its own).
    host: Arc<Mutex<String>>,
    asking: Arc<Mutex<Vec<Asking>>>,
    shut: Arc<AtomicBool>,
}

impl Door {
    pub fn open(app: &AppHandle, host: &str) -> Result<Self, String> {
        let (server, port) = (47811..47821).find_map(|p| Server::http(("127.0.0.1", p)).ok().map(|s| (Arc::new(s), p))).ok_or("no port is free")?;
        let door = Door { server, port, host: Arc::new(Mutex::new(host.into())), asking: Arc::default(), shut: Arc::default() };
        // (A few at once: a page asks for its files together, and one may wait for Garmin.)
        for _ in 0..6 {
            let (app, server, host, asking, shut) = (app.clone(), door.server.clone(), door.host.clone(), door.asking.clone(), door.shut.clone());
            std::thread::spawn(move || {
                while !shut.load(Ordering::SeqCst) {
                    let Ok(Some(ask)) = server.recv_timeout(Duration::from_millis(500)) else { continue };
                    let host = host.lock().unwrap().clone();
                    answer(&app, &host, &asking, ask);
                }
            });
        }
        Ok(door)
    }

    pub fn called(&self, host: &str) {
        *self.host.lock().unwrap() = host.into();
    }

    pub fn close(&self) {
        self.shut.store(true, Ordering::SeqCst);
        self.server.unblock();
    }

    /// The person's answer to the four numbers.
    pub fn say(&self, id: &str, yes: bool) -> bool {
        let mut list = self.asking.lock().unwrap();
        match list.iter_mut().find(|a| a.id == id && a.said.is_none() && a.since.elapsed() < WAIT) {
            Some(a) => {
                a.said = Some(yes);
                true
            }
            None => false,
        }
    }
}

fn head<'a>(ask: &'a Request, name: &'static str) -> Option<&'a str> {
    ask.headers().iter().find(|h| h.field.equiv(name)).map(|h| h.value.as_str())
}

fn answer(app: &AppHandle, host: &str, asking: &Mutex<Vec<Asking>>, mut ask: Request) {
    let a = reply(app, host, asking, &mut ask);
    let kept = ["connection", "transfer-encoding", "content-length"];
    let headers = a.headers.iter().filter(|(k, _)| !kept.contains(&k.to_ascii_lowercase().as_str())).filter_map(|(k, v)| Header::from_bytes(k.as_bytes(), v.as_bytes()).ok()).collect();
    let n = a.body.len();
    let _ = ask.respond(Response::new(a.status.into(), headers, std::io::Cursor::new(a.body), Some(n), None));
}

fn reply(app: &AppHandle, host: &str, asking: &Mutex<Vec<Asking>>, ask: &mut Request) -> Answer {
    if host.is_empty() || head(ask, "Host") != Some(host) {
        return Answer::text(403, "text/plain; charset=utf-8", "Not here.");
    }
    let home = format!("https://{host}");
    let method = ask.method().to_string();
    // (What changes something comes from the page of this Bento only.)
    if !matches!(ask.method(), Method::Get | Method::Head) && head(ask, "Origin").is_some_and(|o| o != home && !(cfg!(debug_assertions) && o == format!("http://{host}"))) {
        return Answer::text(403, "text/plain; charset=utf-8", "Not from there.");
    }
    let target = ask.url().to_string();
    let path = target.split('?').next().unwrap_or("/").to_string();
    if !path.starts_with('/') {
        return Answer::text(400, "text/plain", "no such address");
    }
    if path == "/join" || path.starts_with("/join/") {
        return join(app, asking, ask, &path);
    }
    let Some(local) = app.state::<Shell>().local.lock().unwrap().clone() else { return Answer::text(503, "text/plain", "Bento is starting") };
    let open = matches!(path.as_str(), "/version.json" | "/favicon.svg" | "/manifest.webmanifest");
    let device = who(app, ask);
    if device.is_none() && !open {
        // As a sign-in that ended: the page of Bento knows an answer that leads elsewhere.
        if path.starts_with("/api/") {
            return Answer { status: 302, headers: vec![("Location".into(), "/".into()), ("Cache-Control".into(), "no-store".into())], body: vec![] };
        }
        let mut page = Answer::text(401, "text/html; charset=utf-8", JOIN_PAGE);
        page.headers.push(("X-Frame-Options".into(), "DENY".into()));
        return page;
    }
    let mut body = Vec::new();
    if ask.as_reader().take(MOST_BYTES + 1).read_to_end(&mut body).is_err() || body.len() as u64 > MOST_BYTES {
        return Answer::text(413, "text/plain", "too large");
    }
    let headers = ask.headers().iter().filter(|h| !h.field.equiv("Cookie")).map(|h| (h.field.to_string(), h.value.to_string())).collect();
    let mut a = local.ask(app, Ask { method, url: format!("{home}{target}"), headers, body, device: true });
    a.headers.push(("X-Frame-Options".into(), "DENY".into()));
    // (The cookie of a browser lasts 400 days at most: each start gives it anew.)
    if let (Some(cookie), "/") = (device, path.as_str()) {
        a.headers.push(("Set-Cookie".into(), cookie));
    }
    a
}

fn cookie(value: &str) -> String {
    let secure = if cfg!(debug_assertions) && std::env::var_os("HQ_DEV_TAILSCALE").is_some() { "" } else { " Secure;" };
    format!("{COOKIE}={value}; Path=/; HttpOnly;{secure} SameSite=Lax; Max-Age=34560000")
}

/// Was this device let in? Its cookie, to give again.
fn who(app: &AppHandle, ask: &Request) -> Option<String> {
    let value = head(ask, "Cookie")?.split(';').find_map(|c| c.trim().strip_prefix(COOKIE)?.strip_prefix('=').map(str::to_string))?;
    let (id, key) = value.split_once('.')?;
    let sum = crypto::hex(&crypto::sha256(key.as_bytes()));
    let shell = app.state::<Shell>();
    let mut config = shell.config.lock().unwrap();
    let d = config.devices.iter_mut().find(|d| d.id == id && same(d.key.as_bytes(), sum.as_bytes()))?;
    // (Written down now and then, not with every question.)
    let now = now_ms();
    if now.saturating_sub(d.seen) > 60_000 {
        d.seen = now;
        config::save(app, &config);
    }
    Some(cookie(&value))
}

/// Compared in the same time whatever is wrong.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

/// A device that is not known: `POST /join` begins, `GET /join/<id>` asks what the person said.
fn join(app: &AppHandle, asking: &Mutex<Vec<Asking>>, ask: &mut Request, path: &str) -> Answer {
    let no = |status, why: &str| Answer::json(status, serde_json::json!({ "error": why }));
    let mut list = asking.lock().unwrap();
    list.retain(|a| a.since.elapsed() < WAIT + Duration::from_secs(30));
    if path == "/join" && *ask.method() == Method::Post {
        if list.iter().filter(|a| a.said.is_none()).count() >= MOST_WAITING {
            return no(429, "too many devices ask");
        }
        let (name, kind) = named(ask);
        let n = crypto::random(4).iter().fold(0u32, |n, b| (n << 8) | *b as u32) % 10_000;
        let a = Asking { id: crypto::uuid(), key: crypto::hex(&crypto::random(32)), code: format!("{n:04}"), name, kind, since: Instant::now(), said: None };
        let out = Answer::json(200, serde_json::json!({ "id": a.id, "key": a.key, "code": a.code }));
        let detail = serde_json::json!({ "id": a.id, "code": a.code, "name": a.name, "kind": a.kind }).to_string();
        list.push(a);
        drop(list);
        tell(app, "hq-join", &detail);
        return out;
    }
    let id = path.trim_start_matches("/join/");
    let key = head(ask, "X-Join").unwrap_or("").to_string();
    let Some(at) = list.iter().position(|a| a.id == id && same(a.key.as_bytes(), key.as_bytes())) else { return no(404, "gone") };
    if *ask.method() == Method::Delete {
        let a = list.remove(at);
        drop(list);
        tell(app, "hq-join-over", &serde_json::json!({ "id": a.id }).to_string());
        return Answer::json(200, serde_json::json!({}));
    }
    if list[at].said.is_none() && list[at].since.elapsed() > WAIT {
        return no(404, "gone");
    }
    match list[at].said {
        None => Answer::json(200, serde_json::json!({ "state": "wait" })),
        Some(false) => {
            list.remove(at);
            Answer::json(200, serde_json::json!({ "state": "no" }))
        }
        Some(true) => {
            let a = list.remove(at);
            drop(list);
            let shell = app.state::<Shell>();
            let mut config = shell.config.lock().unwrap();
            // (An id for the list, a key that only the device has.)
            let secret = crypto::hex(&crypto::random(32));
            let id = crypto::hex(&crypto::random(8));
            config.devices.push(Device { id: id.clone(), name: a.name, kind: a.kind, key: crypto::hex(&crypto::sha256(secret.as_bytes())), added: now_ms(), seen: now_ms() });
            config::save(app, &config);
            drop(config);
            tell(app, "hq-joined", "null");
            let mut out = Answer::json(200, serde_json::json!({ "state": "in" }));
            out.headers.push(("Set-Cookie".into(), cookie(&format!("{id}.{secret}"))));
            out
        }
    }
}

/// What to call it: its name in Tailscale, else what its browser says it is.
fn named(ask: &Request) -> (String, String) {
    let agent = head(ask, "User-Agent").unwrap_or("");
    let has = |w: &str| agent.contains(w);
    let (name, kind) = if has("iPad") || has("Tablet") { ("Tablet", "phone") } else if has("iPhone") || has("Android") { ("Phone", "phone") } else { ("PC", "desktop") };
    let from = head(ask, "X-Forwarded-For").and_then(|f| f.split(',').next()).map(str::trim).filter(|f| f.parse::<std::net::IpAddr>().is_ok());
    let own = from.and_then(super::tailscale::name_of);
    (own.unwrap_or_else(|| name.into()), kind.into())
}

/// Tell the page of the window in front; it comes up when the person has to answer.
fn tell(app: &AppHandle, what: &str, detail: &str) {
    if what == "hq-join" {
        crate::tray::show(app);
    }
    if let Some(w) = tabs::any(app) {
        let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('{what}', {{ detail: {detail} }}))"));
        if what == "hq-join" {
            crate::window::flash(&w);
        }
    }
}
