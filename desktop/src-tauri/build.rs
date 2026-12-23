// The Bento page is a remote page: Tauri lets it call only the
// commands that a capability allows (src/page.json). AppManifest makes the
// "allow-<command>" permissions for the commands of main.rs.

/// The tables of Bento (migrations/*.sql) for a Bento on this PC (src/local/store.rs).
fn migrations() {
    let dir = std::path::Path::new("../../migrations").canonicalize().expect("migrations/ is missing");
    println!("cargo:rerun-if-changed={}", dir.display());
    let mut files: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().map(|f| f.path()).filter(|p| p.extension().is_some_and(|e| e == "sql")).collect();
    files.sort();
    let list: String = files.iter().map(|p| format!("    ({:?}, include_str!({:?})),\n", p.file_name().unwrap().to_str().unwrap(), p.to_str().unwrap())).collect();
    let out = std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("migrations.rs");
    std::fs::write(out, format!("const MIGRATIONS: &[(&str, &str)] = &[\n{list}];\n")).unwrap();
}

fn main() {
    migrations();
    println!("cargo:rerun-if-changed=../build/server.js");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "win_minimize",
        "win_toggle_maximize",
        "win_is_maximized",
        "win_is_shown",
        "win_close",
        "win_request_close",
        "win_close_hold",
        "win_close_cancel",
        "win_attention",
        "win_start_drag",
        "win_new",
        "win_focus",
        "win_place",
        "tab_over",
        "tab_end",
        "update_status",
        "update_check",
        "update_install",
        "update_prefs",
        "prefs_get",
        "prefs_set",
        "notify",
        "notify_state",
        "notify_settings",
        "page_here",
        "shell_retry",
        "server_use",
        "shell_trouble",
        "shell_again",
        "shell_releases",
        "host_last_copy",
        "host_info",
        "host_here",
        "host_look",
        "host_server",
        "host_carried",
        "host_ask",
        "host_folder",
        "host_show_folder",
        "host_copy",
        "host_share",
        "host_tailscale",
        "host_answer",
        "host_remove",
        "host_prove",
    ])))
    .expect("failed to run tauri-build");
}
