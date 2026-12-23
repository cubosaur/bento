import { daysBetween, todayIso } from '../../lib/dates';
import { canTell, notify, oneOfAll, whenBack } from '../../lib/notify';
import { prefs } from './prefs';
import { NAME, readState, settings } from './store';

/* "Period is near" (Settings, Notifications, Health): a notification one, two or three days
 * before the period that is likely. The page asks the server only in how many days that is (never
 * a day of Health, so it can tell while Health is locked too), and tells through lib/notify.ts:
 * a message of Windows in the Windows app (also from the tray), a notification of the browser, or
 * a line in Bento (the Android app: only while it is open). It tells once for a period: this
 * device keeps the day it last told, nothing else. */

const TOLD_KEY = 'bento.cycle.told';
/** Not again for this long after it told: the same period. */
const QUIET_DAYS = 10;
const TICK_MS = 30 * 60_000;
let asking = false;
/** The day it last asked on, and was told that no period is near: once a day is enough. */
let askedOn = '';

const text = (due: number) => (due <= 0 ? 'Period is likely today.' : `Period in ~${due} ${due === 1 ? 'day' : 'days'}.`);

async function check(): Promise<void> {
  const p = prefs.value;
  const today = todayIso();
  if (!p.near || asking || askedOn === today || !oneOfAll()) return;
  const told = localStorage.getItem(TOLD_KEY);
  if (told && Math.abs(daysBetween(told, today)) < QUIET_DAYS) return;
  asking = true;
  try {
    // (Nobody would see it now: it looks again when Bento is back in view.)
    if (!(await canTell())) return;
    const { due } = await readState(today);
    if (!settings.value.period || due === null || due < 0 || due > p.nearDays) {
      askedOn = today;
      return;
    }
    notify(NAME, text(due));
    localStorage.setItem(TOLD_KEY, today);
  } catch {
    /* no connection: the next look asks again */
  } finally {
    asking = false;
  }
}

/** A notification as it gives it (Settings: Send a test). */
export const sendTest = (): void => notify(NAME, text(prefs.value.nearDays));

/** The choice changed: it looks again now. */
export function nearAgain(): void {
  askedOn = '';
  void check();
}

/** While the plugin is on (index.tsx: start). Gives the function that stops it. */
export function watchReminder(): () => void {
  const first = window.setTimeout(() => void check(), 6000);
  const timer = window.setInterval(() => void check(), TICK_MS);
  // Back in view: a timer of a page out of view runs late.
  const stop = whenBack(() => void check());
  return () => {
    window.clearTimeout(first);
    window.clearInterval(timer);
    stop();
  };
}
