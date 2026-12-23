//! Tailscale on this PC, asked through its own program: is it there and signed in, what is this PC
//! called, and lead the person's devices to the door of Bento (devices.rs), over https and only
//! inside their own network ("serve", never "funnel", which is for the whole internet).

use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde_json::Value;

/// How it stands, for Settings.
#[derive(Clone, Debug, PartialEq)]
pub enum State {
    /// It is not on this PC.
    Missing,
    /// It is there, but not signed in, or turned off.
    Out,
    /// Its network gives no names with https yet: a switch on its website.
    NoHttps(String),
    /// It leads here, under this address.
    On(String),
    Failed(String),
}

fn program() -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(p) = std::env::var_os("HQ_DEV_TAILSCALE") {
        return Some(PathBuf::from(p));
    }
    let dirs = ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"];
    dirs.iter().filter_map(std::env::var_os).map(|d| PathBuf::from(d).join("Tailscale").join("tailscale.exe")).find(|p| p.is_file())
}

/// What it says, and whether it went well. It can wait for a person: not longer than this.
fn run(args: &[&str], most: Duration) -> Result<(bool, String), String> {
    let mut cmd = Command::new(program().ok_or("missing")?);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut cmd, 0x0800_0000); // no console window
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    // (Read while it runs, so a long answer does not stop it.)
    let read = |r: Option<Box<dyn std::io::Read + Send>>| {
        std::thread::spawn(move || {
            let mut text = String::new();
            if let Some(mut r) = r {
                let _ = r.read_to_string(&mut text);
            }
            text
        })
    };
    let out = read(child.stdout.take().map(|s| Box::new(s) as _));
    let err = read(child.stderr.take().map(|s| Box::new(s) as _));
    let since = Instant::now();
    let ok = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s.success(),
            Ok(None) if since.elapsed() < most => std::thread::sleep(Duration::from_millis(40)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break false;
            }
        }
    };
    Ok((ok, format!("{}{}", out.join().unwrap_or_default(), err.join().unwrap_or_default())))
}

fn json(args: &[&str]) -> Option<Value> {
    let (ok, text) = run(args, Duration::from_secs(8)).ok()?;
    ok.then(|| serde_json::from_str(&text).ok()).flatten()
}

/// Lead the person's devices to this port of this PC.
pub fn lead(port: u16) -> State {
    if program().is_none() {
        return State::Missing;
    }
    let Some(status) = json(&["status", "--json"]) else { return State::Out };
    if status["BackendState"] != "Running" {
        return State::Out;
    }
    let name = status["Self"]["DNSName"].as_str().unwrap_or("").trim_end_matches('.').to_string();
    if name.is_empty() || !status["CertDomains"].as_array().is_some_and(|c| !c.is_empty()) {
        return State::NoHttps("https://login.tailscale.com/admin/dns".into());
    }
    let to = format!("http://127.0.0.1:{port}");
    // The usual port, unless the person leads something else there.
    let now = json(&["serve", "status", "--json"]).unwrap_or(Value::Null);
    let free = |p: u16| {
        let at = &now["Web"][format!("{name}:{p}")]["Handlers"]["/"]["Proxy"];
        let taken = !now["TCP"][p.to_string()].is_null();
        !taken || at.as_str().is_some_and(|a| a.starts_with("http://127.0.0.1:478"))
    };
    let Some(p) = [443, 8443, 10000].into_iter().find(|p| free(*p)) else { return State::Failed("Tailscale has no free port".into()) };
    let https = format!("--https={p}");
    match run(&["serve", "--bg", &https, &to], Duration::from_secs(20)) {
        Ok((true, _)) => State::On(if p == 443 { format!("https://{name}") } else { format!("https://{name}:{p}") }),
        // It must be allowed once, on the website of Tailscale: it says where.
        Ok((false, text)) => match text.split_whitespace().find(|w| w.starts_with("https://login.tailscale.com/")) {
            Some(at) => State::NoHttps(at.into()),
            None => State::Failed(text.lines().find(|l| !l.trim().is_empty()).unwrap_or("Tailscale did not answer").chars().take(200).collect()),
        },
        Err(e) => State::Failed(e),
    }
}

/// No more.
pub fn stop(address: &str) {
    let port = url::Url::parse(address).ok().and_then(|u| u.port()).unwrap_or(443);
    let _ = run(&["serve", &format!("--https={port}"), "off"], Duration::from_secs(5));
}

/// The name of the device with this address in the network, "laptop".
pub fn name_of(ip: &str) -> Option<String> {
    let said = json(&["whois", "--json", ip])?;
    let name = said["Node"]["ComputedName"].as_str().or(said["Node"]["Name"].as_str()?.split('.').next())?;
    (!name.is_empty()).then(|| name.chars().take(60).collect())
}
