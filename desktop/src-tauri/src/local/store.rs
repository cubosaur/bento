//! The data of a Bento on this PC, in one folder (Documents\Bento, or where the person put it):
//!   bento.db   everything written (SQLite, the same tables as at Cloudflare: migrations/)
//!   media\     the pictures
//!   backups\   a copy of bento.db for each night, the newest 30, and one before each change of the tables
//! To go back to a copy: close Bento, and put the copy in the place of bento.db.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use rusqlite::types::{Value, ValueRef};
use rusqlite::Connection;

// MIGRATIONS: (name, sql), made of migrations/*.sql by build.rs.
include!(concat!(env!("OUT_DIR"), "/migrations.rs"));

pub const DB: &str = "bento.db";
const COPIES_KEPT: usize = 30;

/// Why the data cannot be opened.
#[derive(Debug, Clone)]
pub enum Why {
    /// A newer Bento changed it: this version would spoil it.
    Newer,
    /// The file cannot be read.
    Broken(String),
    /// Another Bento has it open (another PC, when the folder is on a drive they share).
    Busy,
    /// The folder cannot be made or written.
    Folder(String),
}

impl Why {
    pub fn word(&self) -> &'static str {
        match self {
            Why::Newer => "newer",
            Why::Broken(_) => "broken",
            Why::Busy => "busy",
            Why::Folder(_) => "folder",
        }
    }
}

pub struct Store {
    pub folder: PathBuf,
    db: Mutex<Connection>,
}

fn why(e: rusqlite::Error) -> Why {
    match e.sqlite_error_code() {
        Some(rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked) => Why::Busy,
        Some(rusqlite::ErrorCode::CannotOpen | rusqlite::ErrorCode::ReadOnly | rusqlite::ErrorCode::PermissionDenied) => Why::Folder(e.to_string()),
        _ => Why::Broken(e.to_string()),
    }
}

impl Store {
    pub fn open(folder: &Path) -> Result<Self, Why> {
        for dir in ["media", "backups"] {
            fs::create_dir_all(folder.join(dir)).map_err(|e| Why::Folder(e.to_string()))?;
        }
        let mut db = Connection::open(folder.join(DB)).map_err(why)?;
        db.busy_timeout(Duration::from_secs(2)).map_err(why)?;
        // One file that is whole whenever nothing is being written (no second file next to it: the
        // folder may be one that a cloud drive copies), and only one Bento at a time.
        db.pragma_update(None, "locking_mode", "EXCLUSIVE").map_err(why)?;
        db.query_row("PRAGMA journal_mode = TRUNCATE", [], |_| Ok(())).map_err(why)?;
        db.execute_batch("PRAGMA synchronous = FULL; PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE; COMMIT;").map_err(why)?;
        let said: String = db.query_row("PRAGMA quick_check(1)", [], |r| r.get(0)).map_err(why)?;
        if said != "ok" {
            return Err(Why::Broken(said));
        }
        migrate(&mut db, folder)?;
        db.execute_batch("PRAGMA foreign_keys = ON").map_err(why)?;
        db.set_prepared_statement_cache_capacity(200);
        Ok(Store { folder: folder.to_path_buf(), db: Mutex::new(db) })
    }

    /// One question to the data: the rows as JSON, and how many were changed.
    pub fn query(&self, sql: &str, params: &str) -> Result<(String, usize), String> {
        let db = self.db.lock().unwrap();
        rows(&db, sql, params)
    }

    /// Several, all of them or none.
    pub fn batch(&self, list: &str) -> Result<String, String> {
        let list: Vec<(String, serde_json::Value)> = serde_json::from_str(list).map_err(|e| e.to_string())?;
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction().map_err(|e| e.to_string())?;
        let mut out = String::from("[");
        for (i, (sql, params)) in list.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&rows(&tx, sql, &params.to_string())?.0);
        }
        tx.commit().map_err(|e| e.to_string())?;
        out.push(']');
        Ok(out)
    }

    // ---------- pictures ----------

    /// The file of a key ("img/<id>"). Pictures get the ending of their kind, so they open in Windows.
    fn file(&self, key: &str) -> Option<PathBuf> {
        let good = |part: &str| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
        let (dir, name) = key.split_once('/')?;
        (good(dir) && good(name)).then(|| self.folder.join("media").join(dir).join(name))
    }

    pub fn put_file(&self, key: &str, bytes: &[u8], kind: &str) -> Result<(), String> {
        let file = self.file(key).ok_or("no such place")?;
        let end = KINDS.iter().find(|(k, _)| *k == kind).map(|(_, e)| *e).ok_or("no such kind of file")?;
        fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
        let (to, tmp) = (file.with_extension(end), file.with_extension("part"));
        fs::write(&tmp, bytes).and_then(|_| fs::rename(&tmp, &to)).map_err(|e| e.to_string())
    }

    /// Where it is, and its kind.
    pub fn find_file(&self, key: &str) -> Option<(PathBuf, &'static str)> {
        let file = self.file(key)?;
        KINDS.iter().map(|(kind, end)| (file.with_extension(end), *kind)).find(|(f, _)| f.is_file())
    }

    /// The names of all pictures ("img/<id>").
    pub fn files(&self) -> Vec<String> {
        let dir = self.folder.join("media").join("img");
        let mut out: Vec<String> = fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|f| Some(format!("img/{}", f.path().file_stem()?.to_str()?))).collect();
        out.sort();
        out
    }

    // ---------- copies ----------

    /// A copy of the data, whole and in one file.
    pub fn copy(&self, name: &str) -> Result<PathBuf, String> {
        let to = self.folder.join("backups").join(format!("{name}.db"));
        copy_to(&self.db.lock().unwrap(), &to)?;
        Ok(to)
    }

    /// The copy of this night; the oldest ones go.
    pub fn nightly(&self) -> Result<(), String> {
        self.copy(&format!("bento-{}", today()))?;
        let list = copies(&self.folder);
        for old in list.iter().take(list.len().saturating_sub(COPIES_KEPT)) {
            let _ = fs::remove_file(old);
        }
        Ok(())
    }

    /// No copy of today yet, and it is past three in the morning.
    pub fn copy_is_due(&self) -> bool {
        let (day, hour) = local_time();
        hour >= 3 && !self.folder.join("backups").join(format!("bento-{day}.db")).is_file()
    }

    /// All of it into another folder, as it is now. The old one stays: the new one is opened first
    /// (hosting.rs).
    pub fn bring_to(&self, to: &Path) -> Result<(), String> {
        let text = |e: std::io::Error| e.to_string();
        for dir in ["media/img", "backups"] {
            fs::create_dir_all(to.join(dir)).map_err(text)?;
            for f in fs::read_dir(self.folder.join(dir)).into_iter().flatten().flatten().filter(|f| f.path().is_file()) {
                fs::copy(f.path(), to.join(dir).join(f.file_name())).map_err(text)?;
            }
        }
        // Last: a folder with a data file is a whole Bento.
        copy_to(&self.db.lock().unwrap(), &to.join(DB))
    }

    /// How much the folder has, in bytes (without the copies).
    pub fn size(&self) -> u64 {
        let of = |p: PathBuf| fs::metadata(p).map(|m| m.len()).unwrap_or(0);
        of(self.folder.join(DB)) + fs::read_dir(self.folder.join("media").join("img")).into_iter().flatten().flatten().map(|f| of(f.path())).sum::<u64>()
    }
}

const KINDS: [(&str, &str); 4] = [("image/png", "png"), ("image/jpeg", "jpg"), ("image/webp", "webp"), ("image/gif", "gif")];

fn copy_to(db: &Connection, to: &Path) -> Result<(), String> {
    let part = to.with_extension("part");
    let _ = fs::remove_file(&part);
    db.execute("VACUUM INTO ?1", [part.to_string_lossy()]).map_err(|e| e.to_string())?;
    fs::rename(&part, to).map_err(|e| e.to_string())
}

/// The copies of the nights, the oldest first.
pub fn copies(folder: &Path) -> Vec<PathBuf> {
    let mut list: Vec<PathBuf> = fs::read_dir(folder.join("backups")).into_iter().flatten().flatten().map(|f| f.path()).filter(|p| p.extension().is_some_and(|e| e == "db") && p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("bento-2"))).collect();
    list.sort();
    list
}

/// Is there a Bento in this folder?
pub fn has_data(folder: &Path) -> bool {
    folder.join(DB).is_file()
}

/// The newest copy takes the place of a file that cannot be read (which is kept under another name).
pub fn use_last_copy(folder: &Path) -> Result<(), String> {
    let copy = copies(folder).pop().ok_or("there is no copy")?;
    let kept = folder.join(format!("bento-unreadable-{}.db", super::now_ms() / 1000));
    fs::rename(folder.join(DB), kept).map_err(|e| e.to_string())?;
    let _ = fs::remove_file(folder.join("bento.db-journal"));
    fs::copy(copy, folder.join(DB)).map(|_| ()).map_err(|e| e.to_string())
}

/// What Bento put into this folder goes; anything else in it stays.
pub fn remove_all(folder: &Path) {
    let _ = fs::remove_file(folder.join(DB));
    let _ = fs::remove_file(folder.join("bento.db-journal"));
    for f in fs::read_dir(folder.join("media").join("img")).into_iter().flatten().flatten() {
        let _ = fs::remove_file(f.path());
    }
    for f in fs::read_dir(folder.join("backups")).into_iter().flatten().flatten().filter(|f| f.path().extension().is_some_and(|e| e == "db")) {
        let _ = fs::remove_file(f.path());
    }
    // (Only when they are empty.)
    for dir in ["media/img", "media", "backups", ""] {
        let _ = fs::remove_dir(folder.join(dir));
    }
}

fn migrate(db: &mut Connection, folder: &Path) -> Result<(), Why> {
    // (The table of wrangler, so a database of Cloudflare can be put here as it is.)
    db.execute_batch("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)").map_err(why)?;
    let done: Vec<String> = db.prepare("SELECT name FROM d1_migrations").and_then(|mut s| s.query_map([], |r| r.get(0))?.collect()).map_err(why)?;
    if done.iter().any(|d| !MIGRATIONS.iter().any(|(name, _)| name == d)) {
        return Err(Why::Newer);
    }
    let todo: Vec<_> = MIGRATIONS.iter().filter(|(name, _)| !done.iter().any(|d| d == name)).collect();
    if let (Some((name, _)), false) = (todo.first(), done.is_empty()) {
        copy_to(db, &folder.join("backups").join(format!("before-{}.db", name.trim_end_matches(".sql")))).map_err(Why::Folder)?;
    }
    for (name, sql) in todo {
        let tx = db.transaction().map_err(why)?;
        tx.execute_batch(sql).map_err(|e| Why::Broken(format!("{name}: {e}")))?;
        tx.execute("INSERT INTO d1_migrations (name) VALUES (?1)", [name]).map_err(why)?;
        tx.commit().map_err(why)?;
    }
    Ok(())
}

/// The rows of one statement as JSON. The parameters are a JSON list.
fn rows(db: &Connection, sql: &str, params: &str) -> Result<(String, usize), String> {
    let text = |e: rusqlite::Error| e.to_string();
    let params: Vec<serde_json::Value> = serde_json::from_str(params).map_err(|e| e.to_string())?;
    let mut st = db.prepare_cached(sql).map_err(text)?;
    for (i, p) in params.into_iter().enumerate() {
        use serde_json::Value as J;
        let v = match p {
            J::Null => Value::Null,
            J::Bool(b) => Value::Integer(b as i64),
            J::Number(n) => n.as_i64().map(Value::Integer).unwrap_or_else(|| Value::Real(n.as_f64().unwrap_or(0.0))),
            J::String(s) => Value::Text(s),
            other => return Err(format!("a parameter cannot be {other}")),
        };
        st.raw_bind_parameter(i + 1, v).map_err(text)?;
    }
    if st.column_count() == 0 {
        let n = st.raw_execute().map_err(text)?;
        return Ok(("[]".into(), n));
    }
    let names: Vec<String> = st.column_names().iter().map(|n| serde_json::to_string(n).unwrap()).collect();
    let mut out = String::from("[");
    let mut list = st.raw_query();
    while let Some(row) = list.next().map_err(text)? {
        out.push_str(if out.len() > 1 { ",{" } else { "{" });
        for (i, name) in names.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(name);
            out.push(':');
            match row.get_ref(i).map_err(text)? {
                ValueRef::Null => out.push_str("null"),
                ValueRef::Integer(n) => out.push_str(&n.to_string()),
                ValueRef::Real(n) => out.push_str(&serde_json::to_string(&n).unwrap()),
                ValueRef::Text(t) => out.push_str(&serde_json::to_string(&String::from_utf8_lossy(t)).unwrap()),
                ValueRef::Blob(_) => return Err("Bento keeps no such values".into()),
            }
        }
        out.push('}');
    }
    out.push(']');
    drop(list);
    let n = db.changes() as usize;
    Ok((out, n))
}

/// The day and the hour as the clock of this PC shows them.
fn local_time() -> (String, u32) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::SYSTEMTIME;
        use windows_sys::Win32::System::SystemInformation::GetLocalTime;
        let mut t: SYSTEMTIME = unsafe { std::mem::zeroed() };
        unsafe { GetLocalTime(&mut t) };
        (format!("{:04}-{:02}-{:02}", t.wYear, t.wMonth, t.wDay), t.wHour as u32)
    }
    #[cfg(not(windows))]
    (String::from("2000-01-01"), 0)
}
pub fn today() -> String {
    local_time().0
}

/// When the last copy was made, in milliseconds.
pub fn last_copy(folder: &Path) -> Option<u64> {
    let made = fs::metadata(copies(folder).pop()?).ok()?.modified().ok()?;
    Some(made.duration_since(SystemTime::UNIX_EPOCH).ok()?.as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bento-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }
    fn count(s: &Store) -> String {
        s.query("SELECT count(*) AS n FROM tags", "[]").unwrap().0
    }

    #[test]
    fn another_folder() {
        let (a, b) = (folder("from"), folder("to"));
        let store = Store::open(&a).unwrap();
        store.put_file("img/x", b"png", "image/png").unwrap();
        store.query("DELETE FROM tags WHERE id != ?1", "[\"tag-home\"]").unwrap();
        store.nightly().unwrap();
        fs::write(a.join("mine.txt"), "not of Bento").unwrap();
        store.bring_to(&b).unwrap();
        let new = Store::open(&b).unwrap();
        assert_eq!(count(&new), "[{\"n\":1}]");
        assert_eq!(new.files(), ["img/x"]);
        assert_eq!(copies(&b).len(), 1);
        drop(store);
        remove_all(&a);
        assert!(!has_data(&a) && a.join("mine.txt").is_file());
        drop(new);
        let _ = (fs::remove_dir_all(a), fs::remove_dir_all(b));
    }

    #[test]
    fn data_that_cannot_be_opened() {
        let dir = folder("why");
        let store = Store::open(&dir).unwrap();
        // Another Bento has it.
        assert!(matches!(Store::open(&dir), Err(Why::Busy)));
        store.nightly().unwrap();
        store.query("DELETE FROM tags", "[]").unwrap();
        store.query("INSERT INTO d1_migrations (name) VALUES ('9999_later.sql')", "[]").unwrap();
        drop(store);
        // A newer Bento changed it, and it stays as it is.
        assert!(matches!(Store::open(&dir), Err(Why::Newer)));
        // A file that is no data: the last copy takes its place, and the file is kept.
        fs::write(dir.join(DB), vec![7u8; 9000]).unwrap();
        assert!(matches!(Store::open(&dir), Err(Why::Broken(_))));
        use_last_copy(&dir).unwrap();
        let store = Store::open(&dir).unwrap();
        assert_eq!(count(&store), "[{\"n\":7}]");
        assert!(fs::read_dir(&dir).unwrap().flatten().any(|f| f.file_name().to_string_lossy().starts_with("bento-unreadable-")));
        drop(store);
        let _ = fs::remove_dir_all(dir);
    }

    /// Old data gets a copy before its tables change.
    #[test]
    fn a_copy_before_a_change() {
        let dir = folder("change");
        fs::create_dir_all(&dir).unwrap();
        let mut db = Connection::open(dir.join(DB)).unwrap();
        db.execute_batch("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)").unwrap();
        for (name, sql) in MIGRATIONS.iter().take(MIGRATIONS.len() - 1) {
            let tx = db.transaction().unwrap();
            tx.execute_batch(sql).unwrap();
            tx.execute("INSERT INTO d1_migrations (name) VALUES (?1)", [name]).unwrap();
            tx.commit().unwrap();
        }
        drop(db);
        drop(Store::open(&dir).unwrap());
        let last = MIGRATIONS.last().unwrap().0.trim_end_matches(".sql");
        assert!(dir.join("backups").join(format!("before-{last}.db")).is_file());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_key_is_no_way_out_of_the_folder() {
        let dir = folder("keys");
        let store = Store::open(&dir).unwrap();
        for bad in ["img/../x", "../x", "img/", "img/a.b", "img\\x", "x"] {
            assert!(store.put_file(bad, b"x", "image/png").is_err(), "{bad}");
            assert!(store.find_file(bad).is_none());
        }
        drop(store);
        let _ = fs::remove_dir_all(dir);
    }
}
