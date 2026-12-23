import { hasKept, syncedFields } from '../../lib/prefs';
import { Signal } from '../../lib/signal';

/* The choices of the journal (Settings: Plugins, Journal, and Notifications): how the text looks,
 * when the journal locks by itself, and the reminder to write. One for all devices since 1.114
 * (lib/prefs.ts: "journal.font" …), and kept on this device too. The PIN is kept by the server
 * (store.ts); the fingerprint is of one phone (finger.ts). */

export type Font = 'sans' | 'serif' | 'mono';
export type TextSize = 'small' | 'standard' | 'large';
/** Minutes after the journal was last on the screen; 0: as soon as it is left. */
export type LockAfter = 0 | 1 | 5 | 15;

export interface JournalPrefs {
  font: Font;
  size: TextSize;
  /** The number of words under the text (off at first). */
  words: boolean;
  lock: LockAfter;
  /** A PC: also when the window is minimized or the PC slept. (A phone always locks when the
   *  app leaves the screen.) */
  lockHidden: boolean;
  /** A notification once a day, when that day has no text yet, at `remindAt` (minutes from
   *  midnight: a time the person types). */
  remind: boolean;
  remindAt: number;
}

const KEY = 'bento.journal';
const START: JournalPrefs = { font: 'sans', size: 'standard', words: false, lock: 0, lockHidden: true, remind: false, remindAt: 21 * 60 };

function tidy(kept: Partial<JournalPrefs> | null): JournalPrefs {
  if (!kept || typeof kept !== 'object') return START;
  return {
    font: kept.font === 'serif' || kept.font === 'mono' ? kept.font : 'sans',
    size: kept.size === 'small' || kept.size === 'large' ? kept.size : 'standard',
    words: kept.words === true,
    lock: kept.lock === 1 || kept.lock === 5 || kept.lock === 15 ? kept.lock : 0,
    lockHidden: kept.lockHidden !== false,
    remind: kept.remind === true,
    remindAt: typeof kept.remindAt === 'number' && kept.remindAt >= 0 && kept.remindAt < 1440 ? Math.floor(kept.remindAt) : START.remindAt,
  };
}

function read(): JournalPrefs {
  try {
    return tidy(JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<JournalPrefs> | null);
  } catch {
    return START;
  }
}

export const prefs = new Signal<JournalPrefs>(read());

function keep(change: Partial<JournalPrefs>): void {
  prefs.set({ ...prefs.value, ...change });
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs.value));
  } catch {
    /* no storage: the choice holds until the page is closed */
  }
}

const shareFields = syncedFields('journal', prefs, keep, tidy, () => hasKept(KEY));

export function setPrefs(change: Partial<JournalPrefs>): void {
  keep(change);
  shareFields(change);
}
