import { todayIso } from '../../lib/dates';
import { canTell, notify, oneOfAll, whenBack } from '../../lib/notify';
import { prefs } from './prefs';
import { readLock } from './store';

/* The reminder to write (Settings, Notifications, Journal): once a day at the time the person
 * typed, a notification, unless the day has a text already. The page asks the server only whether
 * the day has one (never its text, so a locked journal can be reminded of too), and tells through
 * lib/notify.ts: a message of Windows in the Windows app (also from the tray), a notification of
 * the browser, or a line in Bento (the Android app: only while it is open, as the notification
 * before an event). What was told is kept on this device, so each day tells once. */

const TOLD_KEY = 'bento.journal.reminded';
const TICK_MS = 30_000;
let asking = false;

async function check(): Promise<void> {
  const p = prefs.value;
  if (!p.remind || asking || !oneOfAll()) return;
  const now = new Date();
  const today = todayIso();
  if (now.getHours() * 60 + now.getMinutes() < p.remindAt || localStorage.getItem(TOLD_KEY) === today) return;
  asking = true;
  try {
    // (Nobody would see it now: it looks again when Bento is back in view.)
    if (!(await canTell())) return;
    const { wrote } = await readLock(today);
    if (!wrote) notify('Journal', 'Nothing written today yet.');
    localStorage.setItem(TOLD_KEY, today);
  } catch {
    /* no connection: the next look asks again */
  } finally {
    asking = false;
  }
}

/** A notification as the reminder gives it (Settings: Send a test). */
export const sendTest = (): void => notify('Journal', 'Nothing written today yet.');

/** The time changed: a time that is still to come today tells again. */
export function remindAgain(): void {
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < prefs.value.remindAt) localStorage.removeItem(TOLD_KEY);
}

/** While the plugin is on (index.tsx: start). Gives the function that stops it. */
export function watchReminder(): () => void {
  const first = window.setTimeout(() => void check(), 5000);
  const timer = window.setInterval(() => void check(), TICK_MS);
  // Back in view: a timer of a page out of view runs late.
  const stop = whenBack(() => void check());
  return () => {
    window.clearTimeout(first);
    window.clearInterval(timer);
    stop();
  };
}
