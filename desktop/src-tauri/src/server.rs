//! Where Bento is: the address of the server whose page this app shows. The app knows none by
//! itself: the person types it at the first start (offline/index.html), and it is kept in
//! config.json (config.rs). Only that address gets the bridge and the commands of page.json.

use std::time::Duration;

use tauri::AppHandle;
use tauri::Manager;
use url::Url;

use crate::{config, Shell};

/// What a person typed, as an address: "bento.example.com" is "https://bento.example.com/". Only
/// the server counts, not a path behind it. Without a lock (http) only on this PC. None: it is no
/// address.
pub fn clean(text: &str) -> Option<Url> {
    let text = text.trim();
    let full = if text.contains("://") { text.to_string() } else { format!("https://{text}") };
    let url = Url::parse(&full).ok()?;
    let host = url.host_str()?;
    let here = matches!(host, "localhost" | "127.0.0.1");
    // (A name without a dot is a typing mistake, not a server of the internet.)
    if !matches!(url.scheme(), "http" | "https") || !(here || host.contains('.')) {
        return None;
    }
    let port = url.port().map(|p| format!(":{p}")).unwrap_or_default();
    Url::parse(&format!("{}://{host}{port}/", if here { "http" } else { "https" })).ok()
}

/// Is there a Bento? It says so itself (version.json), or it stands behind the sign-in of
/// Cloudflare Access, which answers in its place. Else "none" or "unreachable".
/// Its version ("" behind a sign-in, which does not say).
pub async fn look(home: &Url) -> Result<String, &'static str> {
    let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(10)).build().map_err(|_| "unreachable")?;
    let mut answer = client.get(home.join("version.json").map_err(|_| "none")?).send().await.map_err(|_| "unreachable")?;
    if answer.status().is_redirection() {
        let to = answer.headers().get("location").and_then(|l| l.to_str().ok()).and_then(|l| home.join(l).ok());
        return if to.is_some_and(|u| u.scheme() == "https" && u.host_str().is_some_and(|h| h.ends_with(".cloudflareaccess.com"))) { Ok(String::new()) } else { Err("none") };
    }
    // A few bytes: whatever else is at that address is not read to its end.
    let mut body = Vec::new();
    while let Ok(Some(part)) = answer.chunk().await {
        body.extend_from_slice(&part);
        if body.len() > 4096 {
            return Err("none");
        }
    }
    let said: serde_json::Value = serde_json::from_slice(&body).map_err(|_| "none")?;
    if said["app"] == "bento" {
        Ok(said["version"].as_str().unwrap_or("").chars().take(20).collect())
    } else {
        Err("none")
    }
}

/// The local page: show the Bento at this address from now on. The app starts again for it, since
/// what the window may do is decided when it opens. An error says why not: "address", "none",
/// "unreachable".
#[tauri::command]
pub async fn server_use(app: AppHandle, address: String) -> Result<(), String> {
    use_it(&app, &address, false).await
}

/// `carry`: what is on this PC comes along (hosting.rs).
pub async fn use_it(app: &AppHandle, address: &str, carry: bool) -> Result<(), String> {
    let home = clean(address).ok_or("address")?;
    look(&home).await?;
    {
        let shell = app.state::<Shell>();
        let mut config = shell.config.lock().unwrap();
        config.server = Some(home.to_string());
        config.on_this_pc = false;
        config.kept = false;
        config.carry = carry.then(|| "out".into());
        // (The windows of another Bento: each address keeps its own tabs.)
        config.windows.truncate(1);
        config::save(app, &config);
    }
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::clean;

    #[test]
    fn addresses() {
        let is = |text: &str| clean(text).map(|u| u.to_string());
        assert_eq!(is(" bento.example.com "), Some("https://bento.example.com/".into()));
        assert_eq!(is("https://bento.example.com/#/calendar?x=1"), Some("https://bento.example.com/".into()));
        assert_eq!(is("http://bento.example.com"), Some("https://bento.example.com/".into()));
        assert_eq!(is("me:secret@desk.example.net:8443"), Some("https://desk.example.net:8443/".into()));
        assert_eq!(is("localhost:8787"), Some("http://localhost:8787/".into()));
        for wrong in ["", "bento", "ftp://bento.example.com", "javascript://example.com", "a b.com"] {
            assert_eq!(is(wrong), None, "{wrong}");
        }
    }
}
