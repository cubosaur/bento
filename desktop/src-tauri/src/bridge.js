// The only bridge between the Bento page and Windows (src/lib/desktop.ts). Runs before the page
// scripts on each page of the Bento window, but gives the bridge only to Bento itself and to the
// local page: the sign-in pages of Cloudflare and Google get nothing. The commands are also
// refused for every other site (page.json).
(() => {
  // The right-click menu of the webview (Emoji, Import passwords, Inspect) shows on no page of
  // this window, the sign-in pages too. Bento shows its own menus (src/App.tsx); copy and paste
  // stay on the keys. Capture: it runs before a page can stop the event.
  window.addEventListener('contextmenu', (e) => e.preventDefault(), true);
  const local = location.protocol === 'tauri:' || location.hostname === 'tauri.localhost';
  // The server the person chose (server.rs); empty until then.
  const home = '__HOME__';
  if (window.hqDesktop || !(local || location.origin === home)) return;
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
  const bridge = {
    version: '__VERSION__',
    minimize: () => invoke('win_minimize'),
    toggleMaximize: () => invoke('win_toggle_maximize'),
    isMaximized: () => invoke('win_is_maximized'),
    close: () => invoke('win_close'),
    // Since 1.19: closing waits until the page has saved (tray.rs). requestClose: the close
    // button of the page. closeHold: the page saves and then calls close. closeCancel: the
    // person keeps Bento open. attention: the window comes up and its taskbar icon flashes.
    requestClose: () => invoke('win_request_close'),
    closeHold: () => invoke('win_close_hold'),
    closeCancel: () => invoke('win_close_cancel'),
    attention: () => invoke('win_attention'),
    // (join: the window is held by its only tab, which can go into another window: tabs.rs.)
    startDrag: (join) => invoke('win_start_drag', { join: !!join }),
    // Since 2.0: this window by its name, more windows, and tabs between them (src/lib/tabs.ts).
    label: '__LABEL__',
    newWindow: (label, place, at) => invoke('win_new', { label, place: place ?? null, at: at ?? null }),
    focus: () => invoke('win_focus'),
    place: () => invoke('win_place'),
    tabOver: (x, y, card) => invoke('tab_over', { x, y, card: card ?? null }),
    tabEnd: () => invoke('tab_end'),
    updateReady: () => invoke('update_status'),
    checkUpdate: () => invoke('update_check'),
    installUpdate: () => invoke('update_install'),
    // Since 2.0: look for updates by itself, and take every version or the weekly release.
    updatePrefs: (auto, now) => invoke('update_prefs', { auto, now }),
    // Startup and tray (Settings, Startup & window; tray.rs). Not in an app before 1.11.
    prefs: Object.freeze({
      get: () => invoke('prefs_get'),
      set: (key, value) => invoke('prefs_set', { key, value }),
    }),
    // Since 1.23: a message of Windows, before an event starts (src/plugins/calendar/reminders.ts).
    notify: (title, body) => invoke('notify', { title, body }),
    // Since 1.118: does Windows show them ("on", "off", or "app": off for Bento alone), and the
    // page of Windows where they are turned on (notices.rs). isShown: the window is on the screen
    // (not minimized, not in the tray): a page of the webview cannot tell.
    notifyState: () => invoke('notify_state'),
    openNotifySettings: () => invoke('notify_settings'),
    isShown: () => invoke('win_is_shown'),
    // Since 2.0: where the data is (Settings, Hosting: hosting.rs, src/lib/hosting.ts).
    hosting: Object.freeze({
      info: () => invoke('host_info'),
      here: (carry) => invoke('host_here', { carry: !!carry }),
      look: (address) => invoke('host_look', { address }),
      server: (address, carry) => invoke('host_server', { address, carry: !!carry }),
      carried: () => invoke('host_carried'),
      ask: (method, path, headers, body) => invoke('host_ask', { method, path, headers, body }),
      folder: () => invoke('host_folder'),
      showFolder: () => invoke('host_show_folder'),
      copy: () => invoke('host_copy'),
      share: (on) => invoke('host_share', { on: !!on }),
      tailscale: () => invoke('host_tailscale'),
      answer: (id, yes) => invoke('host_answer', { id, yes: !!yes }),
      remove: (id) => invoke('host_remove', { id }),
      prove: () => invoke('host_prove'),
    }),
    // Since 2.0: the page has opened, and whether it opens without a connection too (window.rs).
    pageHere: (kept) => invoke('page_here', { kept: !!kept }),
  };
  Object.defineProperty(window, 'hqDesktop', { value: Object.freeze(bridge) });
  // Only for the local page: "connecting", "cannot connect", and the question for the server.
  if (local) Object.defineProperty(window, 'hqShell', { value: Object.freeze({ server: home, retry: () => invoke('shell_retry'), use: (address) => invoke('server_use', { address }), trouble: (word) => invoke('shell_trouble', { word: word ?? null }), again: () => invoke('shell_again'), releases: () => invoke('shell_releases'), here: () => invoke('host_here'), folder: () => invoke('host_folder'), lastCopy: () => invoke('host_last_copy') }) });
})();
