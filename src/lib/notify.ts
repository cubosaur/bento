import { android } from './android';
import { TOUCH_DEVICE } from './app';
import { desktop } from './desktop';
import { Signal, toast } from './signal';

/* A notification outside of Bento, for the plugins that tell something at a time (Calendar: before
 * an event; Journal: the reminder to write). In the Windows app it is a message of Windows
 * (desktop/src-tauri/src/main.rs: notify), in a browser a notification of the browser, and where
 * neither is possible a line in Bento itself (the Android app: not yet a notification of the
 * phone). What tells and when is the plugin's (Settings, Notifications).
 *
 * Windows can have notifications off, for all or for Bento alone: it then drops a message without
 * a word. The Windows app says so since 1.118 (notices.rs), and a reminder is a line in Bento
 * while its window is open; Settings shows a warning (components/WindowsOff.tsx). */

/** This device can show a notification outside of Bento, or a line in Bento (the Android app). */
export const canNotify = !!desktop?.notify || !!android || typeof Notification === 'function';

/** What Windows does with a message of Bento: it shows ('on'), they are off for all of Windows
 *  ('off') or for Bento alone ('app'). 'on' where nobody can say (a browser, an older app). */
export const windowsSays = new Signal<'on' | 'off' | 'app'>('on');

export function askWindows(): void {
  void desktop?.notifyState?.().then(
    (says) => {
      const now = says === 'off' || says === 'app' ? says : 'on';
      if (now !== windowsSays.value) windowsSays.set(now);
    },
    () => undefined,
  );
}
if (desktop?.notifyState) {
  askWindows();
  window.addEventListener('focus', askWindows);
  // Also while nobody looks (the tray): it may have been turned on or off meanwhile.
  window.setInterval(askWindows, 30_000);
}

/** All this device can do now is a line in Bento. */
const onlyInBento = (): boolean => (desktop?.notify ? windowsSays.value !== 'on' : typeof Notification !== 'function' || Notification.permission !== 'granted');

/** Would the person see it now? A line in a window that is minimized or in the tray is seen by
 *  nobody: what tells at a time asks this first and waits, and tells when Bento is back in view
 *  (if it still matters then). */
export async function canTell(): Promise<boolean> {
  if (!onlyInBento()) return true;
  if (document.visibilityState !== 'visible') return false;
  // (In the Windows app the page counts as visible also while its window is minimized.)
  return desktop?.isShown ? desktop.isShown().catch(() => true) : true;
}

/** Bento is back in view: what waited looks again. Gives the function that stops it. (The focus
 *  too: in the Windows app no other event says that a minimized window is back.) */
export function whenBack(fn: () => void): () => void {
  const back = () => document.visibilityState === 'visible' && fn();
  document.addEventListener('visibilitychange', back);
  window.addEventListener('focus', back);
  return () => {
    document.removeEventListener('visibilitychange', back);
    window.removeEventListener('focus', back);
  };
}

/** May Bento show notifications here? In a browser this asks the person once. */
export async function allowNotifications(): Promise<boolean> {
  if (desktop?.notify || android || typeof Notification !== 'function') return true;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

/** Tell it: a title and a line under it. */
export function notify(title: string, body: string): void {
  // On a PC it stays a while (a click puts it away). On a phone it stands over the tabs.
  const inBento = () => toast(`${title} · ${body}`, false, { icon: 'bell', ms: TOUCH_DEVICE ? undefined : 20_000 });
  if (desktop?.notify) {
    // (The app refuses it when Windows has them off.)
    void desktop.notify(title, body).catch(() => {
      askWindows();
      inBento();
    });
    return;
  }
  if (typeof Notification === 'function' && Notification.permission === 'granted') {
    try {
      const note = new Notification(title, { body, icon: '/favicon.svg' });
      note.onclick = () => {
        window.focus();
        note.close();
      };
      return;
    } catch {
      /* a phone browser only lets a service worker notify: the line in Bento shows */
    }
  }
  inBento();
}

/** One window of this browser does what must happen once (a reminder): the first one that is open;
 *  when it closes the next one takes over. */
export const oneOfAll = (() => {
  let mine = !navigator.locks;
  void navigator.locks?.request('bento-one', () => {
    mine = true;
    return new Promise<never>(() => {});
  });
  return () => mine;
})();
