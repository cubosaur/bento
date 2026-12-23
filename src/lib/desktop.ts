// The Windows app (desktop/): a window around this page. Its bridge is
// desktop/src-tauri/src/bridge.js. Undefined in a browser.

import type { HostingBridge } from './hosting';
import { share, synced } from './prefs';
import { canLeave, retryFailed, saveState } from './saver';
import { Signal, toast } from './signal';

/** How the Windows app starts and where its window goes (desktop/src-tauri/src/tray.rs). */
export interface DesktopPrefs {
  /** Windows starts Bento when you sign in. */
  autostart: boolean;
  /** After such a start the window stays out of the way. */
  startMinimized: boolean;
  /** A minimized window goes to the tray (next to the clock). */
  minimizeToTray: boolean;
  /** Closing the window keeps Bento running in the tray. */
  closeToTray: boolean;
}

/** Where a window is, in pixels of the screen. */
export interface WindowPlace {
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}
export interface DragCard {
  title: string;
  /** The inside of the svg of its icon. */
  icon: string;
  note: string;
  light: boolean;
}

export interface DesktopBridge {
  /** The version of the app itself (not of this page). */
  version: string;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  isMaximized(): Promise<boolean>;
  /** Close the window now. Call closeWindow() instead: it saves first. */
  close(): Promise<void>;
  /** The close button of the page: the app hides the window (Keep running when closed) or asks
   *  the page to save and close ("hq-close"). Windows app 1.19 and later, as the three below. */
  requestClose?(): Promise<void>;
  /** The page saves and then calls close(): the app waits for it, however long it takes. */
  closeHold?(): Promise<void>;
  /** The person keeps Bento open: the close (or Quit in the tray) is off. */
  closeCancel?(): Promise<void>;
  /** The window comes up (out of the tray too) and its icon on the taskbar flashes. */
  attention?(): Promise<void>;
  /** `join`: the window is held by its only tab, which can go into another window. */
  startDrag(join?: boolean): Promise<void>;
  /** Tabs and windows (lib/tabs.ts): the name of this window, another window, this one in front,
   *  where it is, and which window is under the pointer while a tab is dragged (with the card that
   *  follows it outside of the window). Windows app 2.0 and later. */
  label?: string;
  newWindow?(label: string, place: WindowPlace | null, at: [number, number] | null): Promise<void>;
  focus?(): Promise<void>;
  place?(): Promise<WindowPlace | null>;
  tabOver?(x: number, y: number, card: DragCard | null): Promise<{ label: string; x: number; y: number } | null>;
  tabEnd?(): Promise<void>;
  /** Version of a downloaded app update, or null. The app also sends "hq-app-update". */
  updateReady(): Promise<string | null>;
  /** Look for a new app version now (at most every 5 minutes). */
  checkUpdate(): Promise<void>;
  /** Does the app look for updates by itself, and does it take every version or the weekly
   *  release (lib/updates.ts)? The app keeps both. Windows app 2.0 and later. */
  updatePrefs?(auto: boolean, now: boolean): Promise<void>;
  /** Install the downloaded update and start Bento again. */
  installUpdate(): Promise<void>;
  /** A message of Windows (src/plugins/calendar/reminders.ts). Windows app 1.23 and later. */
  notify?(title: string, body: string): Promise<void>;
  /** Does Windows show them: 'off' for all of Windows, 'app' for Bento alone (lib/notify.ts).
   *  Windows app 1.118 and later; an app before it cannot say, and a message is lost. */
  notifyState?(): Promise<string>;
  /** Opens the page of Windows where they are turned on. Windows app 1.118 and later. */
  openNotifySettings?(): Promise<void>;
  /** The window is on the screen: not minimized, not in the tray. (The page of the app says
   *  "visible" also then.) Windows app 1.118 and later. */
  isShown?(): Promise<boolean>;
  /** The page has opened; `kept`: it opens without a connection too (lib/kept.ts). Windows app 2.0
   *  and later. */
  pageHere?(kept: boolean): Promise<void>;
  /** Where the data is (lib/hosting.ts). Windows app 2.0 and later. */
  hosting?: HostingBridge;
  /** Startup and tray. Not in a Windows app before 1.11. */
  prefs?: {
    get(): Promise<DesktopPrefs>;
    /** Gives all options as they are after the change. */
    set(key: keyof DesktopPrefs, value: boolean): Promise<DesktopPrefs>;
  };
}

declare global {
  interface Window {
    hqDesktop?: DesktopBridge;
  }
}

export const desktop: DesktopBridge | undefined = window.hqDesktop;

/** Startup and tray as the Windows app says they are (null until it answered, or in a browser). */
export const desktopPrefs = new Signal<DesktopPrefs | null>(null);
const DESKTOP_KEYS: (keyof DesktopPrefs)[] = ['autostart', 'startMinimized', 'minimizeToTray', 'closeToTray'];

/** One option of the Windows app. It is a setting of all devices (lib/prefs.ts: "desktop.autostart"
 *  …, 1.114): another PC with the Windows app takes it too. Nothing is sent before it is changed
 *  here once: the app cannot say whether an option was picked or is as it came. */
export function setDesktopPref(key: keyof DesktopPrefs, on: boolean, send = true): void {
  const bridge = desktop?.prefs;
  if (!bridge) return;
  // The switch moves at once; the app says how it is afterwards.
  if (desktopPrefs.value) desktopPrefs.set({ ...desktopPrefs.value, [key]: on });
  bridge.set(key, on).then(
    (p) => desktopPrefs.set(p),
    (err) => {
      toast(typeof err === 'string' ? err : 'The option could not be changed.', true);
      void bridge.get().then((p) => desktopPrefs.set(p), () => undefined);
    },
  );
  if (send) share(`desktop.${key}`);
}

if (desktop?.prefs) {
  void desktop.prefs.get().then((p) => desktopPrefs.set(p), () => undefined);
  for (const key of DESKTOP_KEYS) {
    synced<boolean>({
      name: `desktop.${key}`,
      // (Unknown until the app answered: a value of the server is then set as it is.)
      get: () => desktopPrefs.value?.[key],
      apply: (on) => setDesktopPref(key, on, false),
      parse: (v) => (typeof v === 'boolean' ? v : undefined),
    });
  }
}

// No developer tools in the Windows app (F12 would open them). From
// Windows app 1.112 the app is built without them (desktop/src-tauri/Cargo.toml); an app before it
// still has them, so the page lets none of their keys through: F12, Ctrl+Shift+I, J and C. Not on
// a test server (HQ_DEV_URL), where they are wanted.
if (desktop && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
  window.addEventListener(
    'keydown',
    (e) => {
      const k = e.key.toLowerCase();
      if (e.key === 'F12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && (k === 'i' || k === 'j' || k === 'c'))) e.preventDefault();
    },
    true,
  );
}

/** This is the Windows app, in at least this version. */
export function appAtLeast(major: number, minor: number): boolean {
  const [a = 0, b = 0] = (desktop?.version ?? '').split('.').map(Number);
  return !!desktop && (a > major || (a === major && b >= minor));
}

// ---------- in a browser: the offer to download the app ----------

/** This browser runs on Windows (the app is for Windows). */
export const onWindows = /Windows/.test(navigator.userAgent);

const PROMPT_KEY = 'hq.desktop-prompt';
/** The pop-up at the bottom right shows until it is closed or the download starts. */
export const desktopPromptOff = new Signal(localStorage.getItem(PROMPT_KEY) === 'off');
export function dismissDesktopPrompt(): void {
  localStorage.setItem(PROMPT_KEY, 'off');
  desktopPromptOff.set(true);
}

/** What saves with a delay (the weekly notes, a note being typed) registers a function here
 *  that saves it now. */
export const beforeLeave = new Set<() => unknown>();

/** Save everything that is not saved yet: before the window closes, and before an update.
 *  Waits at most `maxMs` for the saves to finish. True: all is saved, or kept on this device until
 *  the server can be reached (lib/outbox.ts). */
export async function saveAll(maxMs = 2500): Promise<boolean> {
  // A text that is being typed is taken when its field loses the focus.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  await new Promise((r) => setTimeout(r, 0));
  for (const fn of [...beforeLeave]) {
    try {
      void fn();
    } catch {
      /* the other saves still run */
    }
  }
  // A save that failed before gets another try.
  if (saveState.value.kind === 'error') retryFailed();
  const end = Date.now() + maxMs;
  while (saveState.value.kind === 'saving' && Date.now() < end) await pause(50);
  while (!canLeave() && saveState.value.kind === 'waiting' && Date.now() < end) await pause(50);
  return canLeave();
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The window should close, but after five seconds not everything is saved: the warning of
 *  Panels.tsx (CloseWarning) shows. Bento closes by itself as soon as all is saved. */
export const closeStuck = new Signal(false);
/** Closing waits this long for the saves before it warns. */
const CLOSE_WAIT_MS = 5000;
let leaving = false;

/** The window closes for good (the close button, Alt+F4, Quit in the tray): save, then close.
 *  The Windows app (1.19 and later) waits for this page as long as the saves take; after five
 *  seconds the page warns and the taskbar icon flashes. An older app closes after three
 *  seconds by itself. */
async function leave(how: 'one' | 'all' | 'moved' = 'all'): Promise<void> {
  if (!desktop || leaving) return;
  leaving = true;
  try {
    const waits = !!desktop.closeHold;
    void desktop.closeHold?.().catch(() => {});
    if ((await saveAll(waits ? CLOSE_WAIT_MS : 2500)) || !waits) {
      await onClose(how);
      await desktop.close();
      return;
    }
    closeStuck.set(true);
    void desktop.attention?.().catch(() => {});
    let tried = Date.now();
    while (closeStuck.value) {
      const kind = saveState.value.kind;
      if (kind === 'saved' || canLeave()) {
        closeStuck.set(false);
        await onClose(how);
        await desktop.close();
        return;
      }
      if (kind === 'error' && Date.now() - tried > 3000) {
        tried = Date.now();
        retryFailed();
      }
      await pause(100);
    }
  } finally {
    leaving = false;
  }
}

/** The tabs of a window that closes (lib/tabs.ts). */
let onClose: (how: 'one' | 'all' | 'moved') => Promise<void> = async () => undefined;
export const onCloseIs = (fn: typeof onClose): void => void (onClose = fn);

/** The only tab went into another window: this one closes. */
export const leaveMoved = (): void => void leave('moved');

/** The close button of the title bar. */
export function closeWindow(): void {
  // The app knows whether closing only hides the window (Keep running when closed).
  if (desktop?.requestClose) void desktop.requestClose().catch(() => void leave());
  else void leave();
}

/** The warning: close now, with what is not saved. */
export function closeAnyway(): void {
  closeStuck.set(false);
  void desktop?.close();
}

/** The warning: Bento stays open. */
export function keepOpen(): void {
  closeStuck.set(false);
  void desktop?.closeCancel?.().catch(() => {});
}

if (desktop) {
  window.addEventListener('hq-close', (e) => void leave((e as CustomEvent<string>).detail === 'one' ? 'one' : 'all'));
  // The window goes into the tray and the page lives on: save now what waited for a pause.
  window.addEventListener('hq-flush', () => void saveAll());
  // The box of the installer was ticked, but Windows does not take the question (taskbar.rs).
  window.addEventListener('hq-no-taskbar', () => toast('Windows did not add Bento to the taskbar. Right-click its icon there to pin it.', false, { ms: 15000 }));
}
