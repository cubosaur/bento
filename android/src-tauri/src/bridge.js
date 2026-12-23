// The only bridge between the Bento page and Android (src/lib/android.ts). Runs before the page
// scripts on each page of the app, but gives the bridge only to Bento itself (and, in a debug
// build, to the local test server); the sign-in pages of Cloudflare get nothing, and the
// commands are refused for every other site (page.json). Not window.hqDesktop: the page
// reads that as "the Windows app" (window buttons, tray, app updates).
(() => {
  const local = location.protocol === 'tauri:' || location.hostname === 'tauri.localhost';
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
  // The server the person chose (lib.rs); empty until then.
  const home = '__HOME__';
  // The local page (loading, Cannot connect, which server): only Try again and the address.
  if (local) {
    if (!window.bentoShell) Object.defineProperty(window, 'bentoShell', { value: Object.freeze({ server: home, retry: () => invoke('shell_retry'), use: (address) => invoke('server_use', { address }), scan: () => invoke('server_scan') }) });
    return;
  }
  // The sign-in page of Cloudflare Access: only the login code shows (1.46).
  // Google refuses its sign-in in an app, so its button would only lead out of the app, into a
  // browser whose sign-in the app never gets. A sheet of the document, not a <style>: the rules
  // of the page for its own styles do not stop it.
  if (location.hostname.endsWith('.cloudflareaccess.com')) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('.AuthBox-AuthGroup, .AuthBox-AuthGroup + .kumo-divider, a.js-idp, a[href*="accounts.google.com"] { display: none !important; }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } catch {
      /* the button stays; a tap on it does nothing (may_go in lib.rs) */
    }
    return;
  }
  if (window.bentoAndroid || location.origin !== home) return;
  const bridge = {
    // The version of the app itself (not of the page).
    version: '__VERSION__',
    // The app goes to the background (it is not closed: the page lives on).
    exit: () => invoke('app_exit'),
    // Since 1.47: a short buzz when a finger held on a thing opens its menu.
    buzz: () => invoke('app_buzz'),
    // Since 1.49: the widgets on the home screen (src/lib/widget.ts). The page says what they
    // show ("put"), asks what was ticked in one ("ticks") and says what it did ("done", "synced").
    widget: (op, data) => invoke('widget_call', { op: String(op), data: String(data ?? '') }),
    // Since 1.58: the icons of the bars of the phone dark on the light look of the page.
    bars: (light) => invoke('app_bars', { light: !!light }),
    // The fingerprint of the phone as a way into the journal (src/plugins/journal/finger.ts):
    // 'can', 'keep' a text behind it, 'ask' for it back, 'forget'.
    finger: (op, data) => invoke('finger_call', { op: String(op), data: String(data ?? '') }),
    // Since 2.0: the page has opened, and whether it opens without a connection too (lib.rs).
    pageHere: (kept) => invoke('page_here', { kept: !!kept }),
  };
  Object.defineProperty(window, 'bentoAndroid', { value: Object.freeze(bridge) });
})();
