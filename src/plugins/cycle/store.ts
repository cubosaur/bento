import { ApiError } from '../../lib/api';
import { addDays, fromIso, todayIso, toIso } from '../../lib/dates';
import { createPinLock, type PinAnswer } from '../../lib/pinLock';
import { isAway, onBack, pendingKeys } from '../../lib/outbox';
import { settled, track, unsaved } from '../../lib/saver';
import { canSeal, queueSealed } from '../../lib/seal';
import { Signal, toast } from '../../lib/signal';
import { remember } from '../../lib/undo';
import { prefs } from './prefs';

/* Health on this page: its lock, its settings and its days.
 *
 * A day is a period day, a migraine day, both or neither: nothing else is kept.
 * The days and the estimate
 * of the next period come from the server (worker/index.ts: cycle) and are kept here in memory
 * only, never in the copy on the device (lib/store.ts) and never in what Bento loads at its
 * start: while Health is locked, nothing of it is on the page. Without a connection a day can still
 * be marked: that goes on the list of changes sealed (lib/seal.ts), and joins the rest later. Its lock is one of its own
 * (lib/pinLock.ts), not the journal's: either plugin may be off. */

export const NAME = 'Health';

export interface Day {
  period: boolean;
  migraine: boolean;
}

/** The estimate of the server (worker/index.ts: CycleEstimate). */
export interface Estimate {
  next: string | null;
  cycle: number;
  period: number;
  own: boolean;
  start: string | null;
  likely: string[];
}

/** What is kept at the server for all devices, next to the lock. */
export interface Settings {
  known: boolean;
  inExport: boolean;
  /** The usual length of a cycle in days, until two cycles are logged. */
  usual: number;
  /** The halves that are tracked. */
  period: boolean;
  migraine: boolean;
}

export const settings = new Signal<Settings>({ known: false, inExport: false, usual: 28, period: true, migraine: true });

const NONE: Day = { period: false, migraine: false };
/** The days this page has, the ranges that were read ("from|to"), and the estimate. */
const days = new Map<string, Day>();
const loaded = new Set<string>();
let estimate: Estimate | null = null;
/** The days whose save is on its way or failed, and changes that wait for the next PIN because
 *  the door closed first: each with the day as it is to be kept. */
const saving = new Map<string, Day>();
const orphans = new Map<string, Day>();
/** Counts up when a day, the estimate or a range changed: what shows them is drawn again. */
export const changed = new Signal(0);
const bump = () => changed.set(changed.value + 1);

export const lock = createPinLock({
  name: NAME,
  api: '/api/cycle',
  header: 'X-Cycle-Key',
  resetKey: 'bento.cycle.reset',
  after: () => prefs.value.lock,
  hidden: () => prefs.value.lockHidden,
  opened: () => {
    // What could not be saved before it locked (no connection, or the door closed first).
    const waits = [...saving, ...orphans];
    orphans.clear();
    for (const [day, body] of waits) put(day, body);
    bump();
  },
  // Locked: nothing of it stays on the page.
  closed: () => {
    blind.clear();
    days.clear();
    loaded.clear();
    estimate = null;
    bump();
  },
  flush: () => [...saving.keys()].map((day) => settled(`cycle:${day}`)),
});

interface StateOut {
  inExport: boolean;
  usual: number;
  period: boolean;
  migraine: boolean;
  /** Asked with today: the days until the period that is likely (below 0: late). */
  due: number | null;
}

/** How Health is at the server: the lock and the settings. With `today`: also `due`. */
export async function readState(today?: string): Promise<StateOut> {
  const s = await lock.readState<StateOut>(today ? `?today=${today}` : '');
  settings.set({ known: true, inExport: s.inExport, usual: s.usual, period: s.period, migraine: s.migraine });
  return s;
}

// ---------- the month that shows ----------

/** The first day of a month. */
export const monthOf = (day: string): string => `${day.slice(0, 7)}-01`;
export function addMonths(first: string, n: number): string {
  const d = fromIso(first);
  d.setMonth(d.getMonth() + n);
  return toIso(d);
}
/** The month that shows (its first day): the page, its title and its arrows share it. */
export const month = new Signal(monthOf(todayIso()));

// ---------- the days ----------

export const dayOf = (day: string): Day => days.get(day) ?? NONE;
export const est = (): Estimate | null => estimate;
export const rangeLoaded = (from: string, to: string): boolean => loaded.has(`${from}|${to}`);

/** The answer with the newest estimate wins (the saves of two days may cross). */
let asked = 0;
let got = 0;

/** Read the days from `from` to `to` (the weeks of a month) and the estimate. A day that was
 *  changed here and is not saved yet stays as it is here. */
export async function loadRange(from: string, to: string): Promise<void> {
  if (!lock.state.value.open) return;
  const d = lock.door();
  const mine = ++asked;
  try {
    const out = await d.ask<{ days: ({ day: string } & Day)[]; est: Estimate | null }>(`?from=${from}&to=${to}&today=${todayIso()}`);
    // Locked while the request was on its way: nothing of it goes into memory.
    if (!d.same()) return;
    const here = new Map(out.days.map((row) => [row.day, { period: row.period, migraine: row.migraine }]));
    for (let day = from; day <= to; day = addDays(day, 1)) {
      if (unsaved(`cycle:${day}`) || pendingKeys(`sealed:cycle:${day}`)) continue;
      const entry = here.get(day);
      if (entry) days.set(day, entry);
      else days.delete(day);
    }
    if (mine > got) {
      got = mine;
      estimate = out.est;
    }
    loaded.add(`${from}|${to}`);
    bump();
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 423) && d.same() && !loaded.has(`${from}|${to}`) && !(isAway() && canSeal())) toast(`${NAME} could not be read: no connection.`, true);
  }
}

function put(day: string, next: Day): void {
  if (!lock.state.value.open) {
    toast(`${NAME} is locked.`, true);
    return;
  }
  // Snapshot the payload and open door synchronously before queuing in `track`, so locking right
  // after toggling (Lock: On leaving) still saves this change instead of reading cleared memory.
  const payload: Day = { period: next.period, migraine: next.migraine };
  const today = todayIso();
  const was = dayOf(day);
  const fields = Object.fromEntries((['period', 'migraine'] as const).filter((f) => payload[f] !== was[f]).map((f) => [f, payload[f]]));
  const d = lock.door();
  if (payload.period || payload.migraine) days.set(day, payload);
  else days.delete(day);
  bump();
  saving.set(day, payload);
  const mine = ++asked;
  void track(
    `cycle:${day}`,
    async () => {
      try {
        const out = await d.ask<{ est: Estimate | null }>(`/day/${day}`, lock.send({ ...payload, today }, 'PUT'));
        if (d.same() && mine > got) {
          got = mine;
          estimate = out.est;
          bump();
        }
      } catch (err) {
        if (err instanceof ApiError && !err.status && canSeal()) return queueSealed(`cycle:${day}:${Object.keys(fields).join()}`, 'cycle', { day, ...fields });
        if (!(err instanceof ApiError && err.status === 423)) throw err;
        // The door closed first: wait in memory for the next unlock.
        orphans.set(day, payload);
      }
    },
    (saved) => saved && !unsaved(`cycle:${day}`) && saving.delete(day),
  );
}

/** Marked without a connection, on days that were not read: only what was marked is known. */
const blind = new Map<string, Partial<Day>>();
/** The days that show can only be marked now, not read. */
export const isBlind = (from: string, to: string): boolean => isAway() && canSeal() && (!lock.state.value.open || !rangeLoaded(from, to));
export const blindDay = (day: string): Day => ({ ...NONE, ...blind.get(day) });
/** Mark a day so, or take that mark back. (It says nothing of what the day had before.) */
export function markBlind(day: string, what: keyof Day): void {
  const { [what]: had, ...rest } = blind.get(day) ?? {};
  const next = had ? rest : { ...rest, [what]: true };
  blind.set(day, next);
  void queueSealed(`cycle:${day}:blind`, 'cycle', { day, ...next }, (saved) => saved && loaded.clear());
  bump();
}
// Connected again: the marks join the rest.
onBack(() => {
  blind.clear();
  loaded.clear();
  void readState().then(bump, () => undefined);
});

/** A day becomes a period day or a migraine day, or stops being one. A step of Undo. */
export function setDay(day: string, change: Partial<Day>): void {
  const before = dayOf(day);
  const next = { ...before, ...change };
  if (next.period === before.period && next.migraine === before.migraine) return;
  put(day, next);
  remember(
    change.period !== undefined ? 'period day' : 'migraine day',
    () => put(day, before),
    () => put(day, next),
  );
}

// ---------- settings, Export, delete ----------

/** The usual cycle, and which halves are tracked (for all devices). */
export async function setSettings(change: { usual?: number; period?: boolean; migraine?: boolean }): Promise<void> {
  const before = settings.value;
  settings.set({ ...before, ...change });
  try {
    const out = await lock.ask<{ usual: number; period: boolean; migraine: boolean }>('/settings', lock.send(change, 'PUT'));
    settings.set({ ...settings.value, ...out });
    // The estimate goes by them: read again what shows.
    loaded.clear();
    bump();
  } catch (err) {
    settings.set(before);
    toast(err instanceof ApiError && err.status ? `Not kept: ${err.message}.` : 'Bento cannot be reached.', true);
  }
}

/** Health is in Export everything (turning it on asks for the PIN). */
export async function setInExport(on: boolean, pin?: string): Promise<PinAnswer> {
  try {
    const out = await lock.ask<{ inExport: boolean }>('/in-export', lock.send({ on, pin }, 'PUT'));
    settings.set({ ...settings.value, inExport: out.inExport });
    return { ok: true };
  } catch (err) {
    return lock.pinAnswer(err);
  }
}

/** Delete every day of Health, for good. */
export async function deleteAll(pin?: string): Promise<PinAnswer> {
  try {
    await lock.ask('/delete', lock.send({ pin }));
    days.clear();
    loaded.clear();
    orphans.clear();
    saving.clear();
    estimate = null;
    bump();
    return { ok: true };
  } catch (err) {
    return lock.pinAnswer(err);
  }
}
