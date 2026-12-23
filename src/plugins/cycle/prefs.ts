import type { LockAfter } from '../../lib/pinLock';
import { hasKept, syncedFields } from '../../lib/prefs';
import { Signal } from '../../lib/signal';

/* The choices of Health that are kept on the device (Settings: Plugins, Health, and
 * Notifications): when it locks by itself, and the notification before a period. One for all
 * devices since 1.114 (lib/prefs.ts: "cycle.lock" …). The PIN, the usual cycle and which halves
 * are tracked are kept by the server with the lock (store.ts). */

/** How many days before the period that is likely the notification tells. */
export type NearDays = 1 | 2 | 3;

export interface CyclePrefs {
  lock: LockAfter;
  /** A PC: also when the window is minimized or the PC slept. (A phone always locks when the
   *  app leaves the screen.) */
  lockHidden: boolean;
  /** "Period is near": a notification `nearDays` before the period that is likely. */
  near: boolean;
  nearDays: NearDays;
}

const KEY = 'bento.cycle';
const START: CyclePrefs = { lock: 0, lockHidden: true, near: false, nearDays: 2 };

function tidy(kept: Partial<CyclePrefs> | null): CyclePrefs {
  if (!kept || typeof kept !== 'object') return START;
  return {
    lock: kept.lock === 1 || kept.lock === 5 || kept.lock === 15 ? kept.lock : 0,
    lockHidden: kept.lockHidden !== false,
    near: kept.near === true,
    nearDays: kept.nearDays === 1 || kept.nearDays === 3 ? kept.nearDays : 2,
  };
}

function read(): CyclePrefs {
  try {
    return tidy(JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<CyclePrefs> | null);
  } catch {
    return START;
  }
}

export const prefs = new Signal<CyclePrefs>(read());

function keep(change: Partial<CyclePrefs>): void {
  prefs.set({ ...prefs.value, ...change });
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs.value));
  } catch {
    /* no storage: the choice holds until the page is closed */
  }
}

const shareFields = syncedFields('cycle', prefs, keep, tidy, () => hasKept(KEY));

export function setPrefs(change: Partial<CyclePrefs>): void {
  keep(change);
  shareFields(change);
}
