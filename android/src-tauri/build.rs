// The Bento page is a remote page: Tauri lets it call only the
// commands that a capability allows (capabilities/, src/page.json). AppManifest makes the "allow-<command>"
// permissions for the commands of lib.rs.
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["app_exit", "app_buzz", "app_bars", "widget_call", "finger_call", "page_here", "shell_retry", "server_use", "server_scan"])))
        .expect("failed to run tauri-build");
}
