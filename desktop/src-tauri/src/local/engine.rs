//! The engine that runs the server code of Bento in this app: QuickJS, a few of them, each in a
//! thread of its own with the whole code, as Cloudflare runs several of a Worker. A question goes to
//! the next one that is free, so one that waits for Google or Garmin holds up nobody.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rquickjs::{Array, ArrayBuffer, Context, Ctx, Exception, Function, IntoJs, Object, Runtime, Value};

use super::store::Store;
use super::{crypto, Answer, Ask};

/// The code of the server and its version of the web (scripts/desktop-web.mjs makes server.js).
const SERVER: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../build/server.js"));
const PRELUDE: &str = include_str!("prelude.js");
const ENGINES: usize = 3;

enum Job {
    Ask(Ask, Sender<Answer>),
    Clock(String, Sender<Answer>),
}

pub struct Engine {
    jobs: Mutex<Sender<Job>>,
}

/// When the person showed Windows that it is them (hosting.rs: prove): then a forgotten PIN can be
/// set anew.
pub static PROVEN: AtomicU64 = AtomicU64::new(0);

impl Engine {
    pub fn start(store: Arc<Store>) -> Result<Self, String> {
        let (jobs, list) = channel::<Job>();
        let list = Arc::new(Mutex::new(list));
        let (ready, started) = channel::<Result<(), String>>();
        for _ in 0..ENGINES {
            let (store, list, ready) = (store.clone(), list.clone(), ready.clone());
            // (Room for a long JSON text: the parser of the engine calls itself.)
            std::thread::Builder::new().stack_size(16 * 1024 * 1024).spawn(move || run(store, list, ready)).map_err(|e| e.to_string())?;
        }
        // One that runs is enough to start with: they are all the same.
        started.recv().map_err(|e| e.to_string())??;
        Ok(Engine { jobs: Mutex::new(jobs) })
    }

    fn give(&self, make: impl FnOnce(Sender<Answer>) -> Job) -> Answer {
        let (say, said) = channel();
        let sent = self.jobs.lock().unwrap().send(make(say)).is_ok();
        sent.then(|| said.recv().ok()).flatten().unwrap_or_else(|| Answer::json(500, serde_json::json!({ "error": "the server of this app stopped" })))
    }

    pub fn ask(&self, ask: Ask) -> Answer {
        self.give(|say| Job::Ask(ask, say))
    }

    pub fn clock(&self, cron: &str) -> Result<(), String> {
        let a = self.give(|say| Job::Clock(cron.into(), say));
        if a.status == 200 { Ok(()) } else { Err(String::from_utf8_lossy(&a.body).into_owned()) }
    }
}

fn run(store: Arc<Store>, list: Arc<Mutex<Receiver<Job>>>, ready: Sender<Result<(), String>>) {
    let answer: Rc<RefCell<Option<Answer>>> = Rc::default();
    let made = (|| -> Result<(Runtime, Context), String> {
        let rt = Runtime::new().map_err(|e| e.to_string())?;
        rt.set_max_stack_size(8 * 1024 * 1024);
        let ctx = Context::full(&rt).map_err(|e| e.to_string())?;
        ctx.with(|ctx| {
            give(&ctx, store.clone(), answer.clone()).and_then(|_| ctx.eval::<(), _>(SERVER)).and_then(|_| ctx.eval::<(), _>(PRELUDE)).map_err(|e| said(&ctx, e))
        })?;
        Ok((rt, ctx))
    })();
    let (rt, ctx) = match made {
        Ok(both) => both,
        Err(e) => {
            let _ = ready.send(Err(e));
            return;
        }
    };
    let _ = ready.send(Ok(()));
    drop(ready);
    loop {
        // (The lock is held while this one waits: the others wait for the lock.)
        let Ok(job) = list.lock().unwrap().recv() else { return };
        *answer.borrow_mut() = None;
        let begun = ctx.with(|ctx| {
            let start = || -> rquickjs::Result<()> {
                match &job {
                    Job::Ask(ask, _) => {
                        let o = Object::new(ctx.clone())?;
                        o.set("url", ask.url.as_str())?;
                        o.set("method", ask.method.as_str())?;
                        o.set("device", ask.device)?;
                        let headers: Vec<Vec<&str>> = ask.headers.iter().map(|(k, v)| vec![k.as_str(), v.as_str()]).collect();
                        o.set("headers", headers)?;
                        let body: Value = if ask.body.is_empty() { Value::new_null(ctx.clone()) } else { ArrayBuffer::new_copy(ctx.clone(), &ask.body)?.into_value() };
                        ctx.globals().get::<_, Function>("ask")?.call((o, body))
                    }
                    Job::Clock(cron, _) => ctx.globals().get::<_, Function>("clock")?.call((cron.as_str(),)),
                }
            };
            start().map_err(|e| said(&ctx, e))
        });
        if let Err(e) = begun {
            eprintln!("server: {e}");
        }
        // Everything the code waits for has answered already: it runs through.
        while answer.borrow().is_none() {
            match rt.execute_pending_job() {
                Ok(true) => {}
                Ok(false) => break,
                Err(e) => eprintln!("server: {e:?}"),
            }
        }
        let a = answer.borrow_mut().take().unwrap_or_else(|| Answer::json(500, serde_json::json!({ "error": "the server gave no answer" })));
        // (What is left to do after the answer.)
        while let Ok(true) = rt.execute_pending_job() {}
        let (Job::Ask(_, say) | Job::Clock(_, say)) = job;
        let _ = say.send(a);
    }
}

/// An error of the code, as text.
fn said(ctx: &Ctx, e: rquickjs::Error) -> String {
    if !e.is_exception() {
        return e.to_string();
    }
    let v = ctx.catch();
    v.as_exception().map(|x| format!("{} {}", x.message().unwrap_or_default(), x.stack().unwrap_or_default())).unwrap_or_else(|| format!("{v:?}"))
}

/// Text or bytes that the code gives.
fn bytes(v: &Value) -> Vec<u8> {
    if let Some(s) = v.as_string() {
        return s.to_string().unwrap_or_default().into_bytes();
    }
    v.as_object().and_then(|o| ArrayBuffer::from_object(o.clone())).and_then(|b| b.as_bytes().map(<[u8]>::to_vec)).unwrap_or_default()
}

/// Bytes for the code (an ArrayBuffer), rows with how many were changed, and an answer of the internet.
struct Buf(Vec<u8>);
struct Rows(String, usize);
struct Fetched(u16, String, Vec<u8>);

impl<'js> IntoJs<'js> for Buf {
    fn into_js(self, ctx: &Ctx<'js>) -> rquickjs::Result<Value<'js>> {
        ArrayBuffer::new(ctx.clone(), self.0).map(|b| b.into_value())
    }
}
impl<'js> IntoJs<'js> for Rows {
    fn into_js(self, ctx: &Ctx<'js>) -> rquickjs::Result<Value<'js>> {
        let list = Array::new(ctx.clone())?;
        list.set(0, self.0)?;
        list.set(1, self.1 as i32)?;
        Ok(list.into_value())
    }
}
impl<'js> IntoJs<'js> for Fetched {
    fn into_js(self, ctx: &Ctx<'js>) -> rquickjs::Result<Value<'js>> {
        let o = Object::new(ctx.clone())?;
        o.set("status", self.0)?;
        o.set("headers", self.1)?;
        o.set("body", Buf(self.2))?;
        Ok(o.into_value())
    }
}

/// `app`: what prelude.js asks of this program.
fn give(ctx: &Ctx, store: Arc<Store>, answer: Rc<RefCell<Option<Answer>>>) -> rquickjs::Result<()> {
    type Out<T> = rquickjs::Result<T>;
    fn no<T>(ctx: &Ctx, e: impl ToString) -> Out<T> {
        Err(Exception::throw_message(ctx, &e.to_string()))
    }
    let app = Object::new(ctx.clone())?;
    macro_rules! say {
        ($name:literal, $f:expr) => {
            app.set($name, Function::new(ctx.clone(), $f)?)?;
        };
    }
    say!("log", |s: String| eprintln!("server: {s}"));
    say!("bytes", |s: String| -> Buf { Buf(s.into_bytes()) });
    say!("utf8", |v: Value<'_>| String::from_utf8_lossy(&bytes(&v)).into_owned());
    say!("url", |ctx: Ctx<'_>, s: String| -> Out<String> {
        match url::Url::parse(&s) {
            Ok(u) => Ok(serde_json::json!({
                "href": u.as_str(), "protocol": format!("{}:", u.scheme()), "hostname": u.host_str().unwrap_or(""), "pathname": u.path(),
                "search": u.query().map(|q| format!("?{q}")).unwrap_or_default(), "origin": u.origin().ascii_serialization(),
            })
            .to_string()),
            Err(e) => no(&ctx, e),
        }
    });
    say!("uuid", crypto::uuid);
    say!("random", |n: usize| -> Buf { Buf(crypto::random(n)) });
    say!("sha256", |v: Value<'_>| -> Buf { Buf(crypto::sha256(&bytes(&v))) });
    say!("pbkdf2", |k: Value<'_>, salt: Value<'_>, rounds: u32, len: usize| -> Buf { Buf(crypto::pbkdf2(&bytes(&k), &bytes(&salt), rounds, len)) });
    say!("hkdf", |ctx: Ctx<'_>, k: Value<'_>, salt: Value<'_>, info: Value<'_>, len: usize| -> Out<Buf> {
        match crypto::hkdf(&bytes(&k), &bytes(&salt), &bytes(&info), len) {
            Ok(b) => Ok(Buf(b)),
            Err(e) => no(&ctx, e),
        }
    });
    say!("pair", || {
        let (d, p) = crypto::new_pair();
        vec![Buf(d), Buf(p)]
    });
    say!("shared", |ctx: Ctx<'_>, d: Value<'_>, p: Value<'_>| -> Out<Buf> {
        match crypto::shared(&bytes(&d), &bytes(&p)) {
            Ok(b) => Ok(Buf(b)),
            Err(e) => no(&ctx, e),
        }
    });
    say!("aes", |ctx: Ctx<'_>, open: bool, k: Value<'_>, iv: Value<'_>, d: Value<'_>| -> Out<Buf> {
        match crypto::aes(open, &bytes(&k), &bytes(&iv), &bytes(&d)) {
            Ok(b) => Ok(Buf(b)),
            Err(e) => no(&ctx, e),
        }
    });
    say!("proven", || PROVEN.load(Ordering::SeqCst) as f64);
    say!("fetch", |ctx: Ctx<'_>, url: String, method: String, headers: String, body: Value<'_>, ms: f64| -> Out<Fetched> { fetch(&url, &method, &headers, bytes(&body), ms as u64).or_else(|e| no(&ctx, e)) 
    });

    let s = store.clone();
    say!("query", move |ctx: Ctx<'_>, sql: String, params: String| -> Out<Rows> { s.query(&sql, &params).map(|(rows, n)| Rows(rows, n)).or_else(|e| no(&ctx, format!("{e}: {sql}"))) });
    let s = store.clone();
    say!("batch", move |ctx: Ctx<'_>, list: String| -> Out<String> { s.batch(&list).or_else(|e| no(&ctx, e)) });
    let s = store.clone();
    say!("putFile", move |ctx: Ctx<'_>, key: String, v: Value<'_>, kind: String| -> Out<()> { s.put_file(&key, &bytes(&v), &kind).or_else(|e| no(&ctx, e)) });
    let s = store.clone();
    say!("findFile", move |key: String| s.find_file(&key).map(|(_, kind)| kind));
    let s = store.clone();
    say!("files", move || s.files());
    let s = store.clone();
    say!("nightly", move |ctx: Ctx<'_>| -> Out<()> { s.nightly().or_else(|e| no(&ctx, e)) });
    say!("answer", move |status: u16, headers: String, body: Value<'_>, file: String| {
        let headers: Vec<(String, String)> = serde_json::from_str(&headers).unwrap_or_default();
        let body = if file.is_empty() { bytes(&body) } else { store.find_file(&file).and_then(|(f, _)| std::fs::read(f).ok()).unwrap_or_default() };
        *answer.borrow_mut() = Some(Answer { status, headers, body });
    });
    ctx.globals().set("app", app)
}

/// Ask the internet: only Google Calendar and Garmin, by the server code. A way to another address
/// is not followed.
fn fetch(url: &str, method: &str, headers: &str, body: Vec<u8>, ms: u64) -> Result<Fetched, String> {
    let headers: Vec<(String, String)> = serde_json::from_str(headers).map_err(|e| e.to_string())?;
    let method = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
    // (Without the address: a calendar has its secret in it.)
    let no = |e: reqwest::Error| e.without_url().to_string();
    tauri::async_runtime::block_on(async {
        let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_millis(ms.clamp(1000, 60_000))).build().map_err(no)?;
        let mut ask = client.request(method, url);
        for (k, v) in headers {
            ask = ask.header(k, v);
        }
        if !body.is_empty() {
            ask = ask.body(body);
        }
        let r = ask.send().await.map_err(no)?;
        let status = r.status().as_u16();
        let headers: Vec<(String, String)> = r.headers().iter().filter_map(|(k, v)| Some((k.to_string(), v.to_str().ok()?.to_string()))).collect();
        Ok(Fetched(status, serde_json::to_string(&headers).unwrap(), r.bytes().await.map_err(no)?.to_vec()))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value as J};

    /// (The folder goes last, once the engine has let go of the file in it.)
    struct Folder(std::path::PathBuf);
    impl Drop for Folder {
        fn drop(&mut self) {
            for _ in 0..20 {
                if std::fs::remove_dir_all(&self.0).is_ok() {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
        }
    }
    struct Here(Engine, Arc<Store>, Folder);
    impl Here {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("bento-test-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            let store = Arc::new(Store::open(&dir).unwrap());
            Here(Engine::start(store.clone()).unwrap(), store, Folder(dir))
        }
        fn ask(&self, method: &str, path: &str, headers: &[(&str, &str)], body: impl Into<Vec<u8>>) -> Answer {
            let headers = headers.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
            self.0.ask(Ask { method: method.into(), url: format!("http://bento.localhost{path}"), headers, body: body.into(), device: false })
        }
        fn json(&self, method: &str, path: &str, headers: &[(&str, &str)], body: J) -> (u16, J) {
            let a = self.ask(method, path, headers, if body.is_null() { vec![] } else { body.to_string().into_bytes() });
            (a.status, serde_json::from_slice(&a.body).unwrap_or(J::Null))
        }
    }

    /// The server code runs here as at Cloudflare: tasks, a picture, a PIN lock, the copy of the night.
    #[test]
    fn a_bento_on_this_pc() {
        let b = Here::new("whole");
        let (status, boot) = b.json("GET", "/api/boot", &[], J::Null);
        assert_eq!(status, 200, "{boot}");
        assert!(boot["email"].as_str().unwrap().starts_with("pc:"));
        assert_eq!(boot["seal"]["pub"].as_str().unwrap().len(), 88);

        let task = json!({ "day": "2026-06-03", "text": "Water the plants ☘", "state": "open", "parentId": null, "sort": 1.5, "tagId": null });
        let (status, said) = b.json("PUT", "/api/items/one", &[], task);
        assert_eq!((status, said["text"].as_str()), (200, Some("Water the plants ☘")), "{said}");
        let (_, week) = b.json("GET", "/api/week?start=2026-06-01", &[], J::Null);
        assert_eq!(week["items"][0]["sort"], 1.5);
        assert_eq!(b.json("GET", "/api/week?start=2026-06-02", &[], J::Null).0, 400);
        assert_eq!(b.json("GET", "/api/nothing", &[], J::Null).0, 404);

        let picture = vec![0u8, 255, 1, 254, 13, 10];
        assert_eq!(b.ask("PUT", "/api/media/pic", &[("Content-Type", "image/png")], picture.clone()).status, 200);
        let got = b.ask("GET", "/api/media/pic", &[], vec![]);
        assert_eq!(got.body, picture);
        assert!(b.2.0.join("media/img/pic.png").is_file());

        let (_, pin) = b.json("PUT", "/api/journal/pin", &[], json!({ "pin": "2580" }));
        let key = pin["key"].as_str().expect("a key").to_string();
        assert_eq!(b.json("GET", "/api/journal?from=2026-06-01&to=2026-06-07", &[], J::Null).0, 423);
        assert_eq!(b.json("PUT", "/api/journal/day/2026-06-03", &[("X-Journal-Key", &key)], json!({ "body": "Rain." })).0, 200);
        assert_ne!(b.json("POST", "/api/journal/unlock", &[], json!({ "pin": "1111" })).0, 200);

        b.0.clock("0 3 * * *").unwrap();
        assert_eq!(super::super::store::copies(&b.2.0).len(), 1);
        assert!(!b.1.copy_is_due());
    }
}
