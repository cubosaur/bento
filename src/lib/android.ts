// The Android app (android/): a window around this page, as the Windows app is (desktop.ts). Its
// bridge is android/src-tauri/src/bridge.js; the back button and leaving the app come from
// android/src-tauri/gen/android (MainActivity.kt). Undefined in a browser and in the Windows app.

import { saveAll } from './desktop';

export interface AndroidBridge {
  /** The version of the app itself (not of this page). */
  version: string;
  /** The app goes to the background (it is not closed: the page lives on). */
  exit(): Promise<void>;
  /** A short buzz of the phone: a finger held on a thing opened its menu. Android app 1.47 and later. */
  buzz?(): Promise<void>;
  /** The widgets on the home screen (lib/widget.ts): tell them, and ask what was ticked there.
   *  Android app 1.49 and later. */
  widget?(op: string, data: string): Promise<string>;
  /** The icons of the bars of the phone: dark (light: true, on the light look) or light.
   *  Android app 1.58 and later. */
  bars?(light: boolean): Promise<void>;
  /** The fingerprint of the phone as a way into the journal (plugins/journal/finger.ts): 'can'
   *  (is one set up: "yes", "none" or "no"), 'keep' (guard this text with it), 'ask' (give the
   *  text back after a fingerprint: "" when it was not given) and 'forget'. Only an Android app that
   *  has it (the one released with the journal, and later). */
  finger?(op: string, data: string): Promise<string>;
  /** The page has opened; `kept`: it opens without a connection too (lib/kept.ts). Android app 2.0
   *  and later. */
  pageHere?(kept: boolean): Promise<void>;
}

declare global {
  interface Window {
    bentoAndroid?: AndroidBridge;
    /** The back button of the phone asks this first (MainActivity.kt). True: the page used the
     *  press; false: nothing is open on Notes, and the app goes to the background. */
    __bentoBack?: () => boolean;
    /** A widget opened the app (MainActivity.kt): 'add' the Add line of today, 'note' a new
     *  weekly note (1.84), 'calendar' the calendar, 'week' the week of today. True: the page did it
     *  (a page before 1.84 does 'note' as 'week'). */
    __bentoOpen?: (what: string) => boolean;
  }
}

export const android: AndroidBridge | undefined = window.bentoAndroid;

/** What the back button does when nothing is open (App.tsx): go to Notes from another page
 *  (true), or nothing on Notes (false). */
let home: () => boolean = () => false;
export function onBackHome(fn: () => boolean): () => void {
  home = fn;
  return () => {
    if (home === fn) home = () => false;
  };
}

/** What the back button closes before it goes home, when no menu, dialog or field is open: a
 *  page that opened inside a page (Settings: the page of one plugin). The one added last is asked
 *  first; true: it closed something, and the press is used. */
const closers = new Set<() => boolean>();
export function onBack(close: () => boolean): () => void {
  closers.add(close);
  return () => void closers.delete(close);
}

/** Where text is typed. */
const FIELDS = 'input, textarea, select, [contenteditable="true"]';

/** What Escape does on a PC, where the focus is. */
function escape(): true {
  const at = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
  at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
  return true;
}

/** Something that the back button closes is open: a menu, a dialog, a text field, a sketch of the
 *  weekly notes that has its pen, the panel of the calendar. */
function somethingOpen(): boolean {
  const field = document.activeElement;
  return !!document.querySelector('[data-popover], .dialog-backdrop, .sk-on, .cal-side, .drawer-back.open') || (field instanceof HTMLElement && field.matches(FIELDS));
}

/** The back gesture of the phone (a swipe from the edge of the screen) starts with a finger on
 *  the page, and that finger already closes a menu or a field (a press outside it). The back
 *  that follows is then used up: it must not go on to Notes or put the app away as well (1.47:
 *  with a menu open, one swipe closed the menu and left the app). `downOpen`: when a finger went
 *  down while something was open; `cancelled`: when the phone took a finger away from the page. */
let downOpen = 0;
let cancelled = 0;
function usedUp(): boolean {
  const now = performance.now();
  const used = downOpen > 0 && !somethingOpen() && (cancelled >= downOpen ? now - cancelled < 900 : now - downOpen < 500);
  downOpen = 0;
  return used;
}

/** The back button: one thing that is open closes with each press, as with Escape on a PC. */
function back(): boolean {
  if (usedUp()) return true;
  // A menu (the one on top first).
  if (document.querySelector('[data-popover]')) return escape();
  // A dialog (on the phone also an event of the calendar), and a sketch of the weekly notes
  // that has its pen (1.69: it puts the pen away).
  if (document.querySelector('.dialog-backdrop, .sk-on')) return escape();
  // A text field that is open (the keyboard went with the press before): it closes, and what
  // was typed is kept. (Escape would drop it: back is not "undo" on a phone.)
  const field = document.activeElement;
  if (field instanceof HTMLElement && field.matches(FIELDS)) {
    field.blur();
    return true;
  }
  // The sidebar that is open over the page, and the panel at the right of the calendar (a wide
  // window: the phone turned).
  if (document.querySelector('.drawer-back.open, .cal-side')) return escape();
  // A page inside a page (Settings: the page of one plugin): back to the one it came from.
  for (const close of [...closers].reverse()) if (close()) return true;
  return home();
}

/** The app goes to the background: save at once what waited for a pause (saveAll: "Your
 *  changes are automatically saved" stays true). One save at a time. */
let saving = false;
function flush(): void {
  if (saving) return;
  saving = true;
  void saveAll().finally(() => (saving = false));
}

/** A field that stays open after Enter (the Add line of a day, the line for the next task) moves
 *  down with what was added: it stays in view over the keyboard. */
function keepInView(e: KeyboardEvent): void {
  if (e.key !== 'Enter') return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const field = document.activeElement;
      // (With the frame around the Add line.)
      if (field instanceof HTMLElement && field.matches(FIELDS)) (field.closest('.add-box') ?? field).scrollIntoView({ block: 'nearest' });
    }),
  );
}

if (android) {
  window.__bentoBack = back;
  window.addEventListener('pointerdown', () => (downOpen = somethingOpen() ? performance.now() : 0), true);
  window.addEventListener('pointercancel', () => (cancelled = performance.now()), true);
  window.addEventListener('keydown', keepInView, true);
  // MainActivity.kt: onStop (another app, the home screen, the screen off).
  window.addEventListener('bento-leave', flush);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
}
