import { ApiError, call, newId } from '../../lib/api';
import { TOUCH_DEVICE } from '../../lib/app';
import { addDays, mondayOf } from '../../lib/dates';
import { beforeLeave, saveAll } from '../../lib/desktop';
import { proveByWindows } from '../../lib/hosting';
import { isAway, onBack, pendingKeys } from '../../lib/outbox';
import { holdSave, settled, track, unsaved } from '../../lib/saver';
import { canSeal, queueSealed } from '../../lib/seal';
import { Signal, toast } from '../../lib/signal';
import { prefs } from './prefs';

/* The journal on this page: its lock and the text of its days.
 *
 * The lock is the server's (worker/index.ts: journal). While a PIN is set, the text of a day
 * comes only with the key that the right PIN gets. That key and the text are kept here in memory
 * only, never in the copy on the device (lib/store.ts), so a locked journal has nothing of it
 * on the page: locking drops both. A text that is typed is saved a moment later (lib/saver.ts,
 * the save dot), and before the journal locks.
 *
 * Without a connection the text of a day that is open here goes on the list of changes sealed
 * (lib/seal.ts), and a day that was not read can still be written ("blind", below): what was
 * written before cannot be read then, since it is never kept on the device. */

export interface Lock {
  /** The server said how it is. */
  known: boolean;
  /** A PIN is set. */
  pin: boolean;
  /** The text can be read here now (no PIN, or the right one was given). */
  open: boolean;
  /** No PIN is taken before this time (ms): five wrong ones. 0: none. */
  until: number;
  /** The journal is in Export everything. */
  inExport: boolean;
  /** The devices that open it by a fingerprint (their ids). */
  devices: string[];
}

export const lock = new Signal<Lock>({ known: false, pin: false, open: false, until: 0, inExport: false, devices: [] });

/** What a try with a PIN gave. `left` < 0: not a wrong PIN, `text` says what went wrong. */
export type PinAnswer = { ok: true } | { ok: false; left: number; wait: number; text?: string };

const HEADER = 'X-Journal-Key';
/** The key of the open door: in memory only. */
let key: string | null = null;

const withKey = (k: string | null, init: RequestInit): RequestInit => (k ? { ...init, headers: { ...init.headers, [HEADER]: k } } : init);
const send = (body: unknown, method = 'POST'): RequestInit => ({ method, body: JSON.stringify(body) });

/** Ask the server with the key. It says the journal is locked (the door ended there): locked here too. */
async function ask<T>(path: string, init: RequestInit = { method: 'GET' }): Promise<T> {
  const k = key;
  try {
    return await call<T>(path, withKey(k, init));
  } catch (err) {
    if (err instanceof ApiError && err.status === 423 && k === key) closed();
    throw err;
  }
}

/** What the server said to a try with a PIN, as a PinAnswer. */
export function pinAnswer(err: unknown): PinAnswer {
  if (err instanceof ApiError && (err.status === 401 || err.status === 429)) {
    const body = (err.body ?? {}) as { left?: number; wait?: number; device?: boolean };
    const wait = Number(body.wait) || 0;
    if (wait) lock.set({ ...lock.value, until: Date.now() + wait * 1000 });
    if (body.device === false) return { ok: false, left: -1, wait: 0, text: 'This phone does not open the journal any more. Use the PIN.' };
    return { ok: false, left: Number(body.left) || 0, wait };
  }
  return { ok: false, left: -1, wait: 0, text: err instanceof ApiError && err.status ? err.message : 'Bento cannot be reached.' };
}

// ---------- the lock ----------

interface StateOut {
  pin: boolean;
  open: boolean;
  wait: number;
  wrote: boolean;
  inExport: boolean;
  devices: string[];
}

/** How the journal is at the server. With a day: has that day a text (the reminder asks). */
export async function readLock(day?: string): Promise<StateOut> {
  const k = key;
  const s = await call<StateOut>(`/api/journal/state${day ? `?day=${day}` : ''}`, withKey(k, { method: 'GET' }));
  if (k !== key) return s;
  if (!s.open && key) closed();
  lock.set({ known: true, pin: s.pin, open: s.open, until: s.wait ? Date.now() + s.wait * 1000 : 0, inExport: s.inExport, devices: s.devices ?? [] });
  keepPin(s.pin);
  return s;
}

function opened(k: string | null): void {
  key = k;
  seenAt = Date.now();
  lock.set({ ...lock.value, known: true, open: true, until: 0 });
  // What was typed just before the journal locked and could not be saved then (no connection, or
  // the door closed first).
  const waits = [...saving, ...orphans];
  orphans.clear();
  for (const [day, body] of waits) {
    days.set(day, body);
    save(day);
  }
  bump();
}

/** The journal is locked here: the key and every text are gone from the page. */
function closed(): void {
  key = null;
  days.clear();
  atServer.clear();
  loaded.clear();
  if (lock.value.open) lock.set({ ...lock.value, open: false });
  bump();
}

export async function unlock(pin: string): Promise<PinAnswer> {
  try {
    opened((await call<{ key: string | null }>('/api/journal/unlock', send({ pin }))).key);
    return { ok: true };
  } catch (err) {
    return pinAnswer(err);
  }
}

/** Verify the PIN without unlocking (step 0 of Change PIN keeps a locked journal locked). */
export async function checkPin(pin: string): Promise<PinAnswer> {
  try {
    await call<{ key: string | null }>('/api/journal/unlock', send({ pin, check: true }));
    return { ok: true };
  } catch (err) {
    return pinAnswer(err);
  }
}

/** Open with what this device keeps behind the fingerprint of the phone (finger.ts). */
export async function unlockDevice(device: string, secret: string): Promise<PinAnswer> {
  try {
    opened((await call<{ key: string | null }>('/api/journal/unlock', send({ device, secret }))).key);
    return { ok: true };
  } catch (err) {
    return pinAnswer(err);
  }
}

/** Lock now: what is typed is saved first, then the key and the text leave the page. */
export function lockNow(): void {
  if (!lock.value.pin || !lock.value.open) return;
  flush();
  dropBlind();
  const k = key;
  const waits = [...saving.keys()].map((day) => settled(`journal:${day}`));
  closed();
  // The door closes at the server too, once nothing waits to be saved through it.
  if (k) void Promise.all(waits).then(() => call('/api/journal/lock', withKey(k, send({}))).catch(() => undefined));
}

/** Set a PIN (pin: null takes the lock away). With a PIN there is one: `current`, or `reset`
 *  after Forgot PIN and a new sign-in. Every device that opened by fingerprint is out. */
export async function setPin(pin: string | null, how: { current?: string; reset?: boolean } = {}): Promise<PinAnswer> {
  try {
    const out = await call<{ pin: boolean; key: string | null }>('/api/journal/pin', send({ pin, ...how }, 'PUT'));
    lock.set({ ...lock.value, known: true, pin: out.pin, devices: [] });
    opened(out.key);
    resetDone();
    return { ok: true };
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) return { ok: false, left: -1, wait: 0, text: 'Sign in to Bento again first: Forgot PIN.' };
    return pinAnswer(err);
  }
}

// ---------- Forgot PIN ----------

const RESET_KEY = 'bento.journal.reset';
const RESET_MS = 15 * 60_000;

/** Forgot PIN: the server notes the time, and the person signs in to Bento again (the page goes
 *  to the sign-out of Cloudflare Access, which comes back here: 'away'). After that sign-in a new
 *  PIN can be set (`resetAsked`). Local development has no sign-in: 'here', the new PIN at once. */
export async function forgotPin(): Promise<'here' | 'away'> {
  const out = await call<{ signOut: boolean; windows?: true }>('/api/journal/reset', send({}));
  // (A Bento on this PC: Windows asks the person.)
  if (out.windows) await proveByWindows();
  localStorage.setItem(RESET_KEY, String(Date.now()));
  if (!out.signOut) return 'here';
  await saveAll();
  location.href = `/cdn-cgi/access/logout?returnTo=${encodeURIComponent(`${location.origin}/`)}`;
  return 'away';
}

/** Forgot PIN was asked a moment ago on this device: the new PIN is to be set. */
export function resetAsked(): boolean {
  const at = Number(localStorage.getItem(RESET_KEY));
  return at > 0 && Date.now() - at < RESET_MS;
}

export const resetDone = (): void => localStorage.removeItem(RESET_KEY);

// ---------- the text of the days ----------

/** The days this page has: their text ('' : none). */
const days = new Map<string, string>();
/** The same as the server last had it: what a sealed text is measured against. */
const atServer = new Map<string, string>();
/** The weeks (their Mondays) that were read. */
const loaded = new Set<string>();
/** Counts up when a text, a week or the lock changed: what shows them is drawn again. */
export const changed = new Signal(0);
const bump = () => changed.set(changed.value + 1);

export const textOf = (day: string): string => days.get(day) ?? '';
export const hasText = (day: string): boolean => !!days.get(day)?.trim();
export const weekLoaded = (start: string): boolean => loaded.has(start);

/** Read the seven days from this Monday. A day that was changed here and is not saved yet stays
 *  as it is here. */
export async function loadWeek(start: string): Promise<void> {
  if (!lock.value.open) return;
  const k = key;
  try {
    const out = await ask<{ days: { day: string; body: string }[] }>(`/api/journal?from=${start}&to=${addDays(start, 6)}`);
    // Locked while the request was on its way: nothing of it goes into memory.
    if (!lock.value.open || k !== key) return;
    const got = new Map(out.days.map((d) => [d.day, d.body]));
    for (let i = 0; i < 7; i++) {
      const day = addDays(start, i);
      if (timers.has(day) || unsaved(`journal:${day}`) || pendingKeys(`sealed:journal:${day}`)) continue;
      days.set(day, got.get(day) ?? '');
      atServer.set(day, got.get(day) ?? '');
    }
    loaded.add(start);
    bump();
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 423) && lock.value.open && !loaded.has(start) && !(isAway() && canSeal())) toast('The journal could not be read: no connection.', true);
  }
}

/** The days whose text waits a moment before it is saved, the texts whose save is on its way or
 *  failed, and texts that could not be saved because the journal locked first (both are saved
 *  after the next PIN). */
const timers = new Map<string, number>();
const saving = new Map<string, string>();
const orphans = new Map<string, string>();
const SAVE_MS = 900;

export function setText(day: string, body: string): void {
  days.set(day, body);
  bump();
  window.clearTimeout(timers.get(day));
  timers.set(
    day,
    window.setTimeout(() => save(day), SAVE_MS),
  );
}

function save(day: string): void {
  window.clearTimeout(timers.get(day));
  timers.delete(day);
  const body = days.get(day);
  if (body === undefined) return;
  // (The key of now: the journal may lock before the save runs.)
  const k = key;
  const base = atServer.get(day) ?? '';
  saving.set(day, body);
  void track(
    `journal:${day}`,
    async () => {
      // (Sealed ones of this day still wait: this one goes the same way, after them.)
      if (pendingKeys(`sealed:journal:${day}`)) return sealDay(day, body, base);
      try {
        await call(`/api/journal/day/${day}`, withKey(k, send({ body }, 'PUT')));
        if (atServer.has(day)) atServer.set(day, body);
      } catch (err) {
        if (err instanceof ApiError && !err.status && canSeal()) return sealDay(day, body, base);
        if (!(err instanceof ApiError && err.status === 423)) throw err;
        // The door closed first: the text waits here, in memory, for the next PIN.
        if (key && key !== k) await call(`/api/journal/day/${day}`, withKey(key, send({ body }, 'PUT')));
        else orphans.set(day, body);
      }
    },
    (saved) => saved && !unsaved(`journal:${day}`) && saving.delete(day),
  );
}

/** The text of an open day, sealed: the server puts it together with what it has. */
const sealDay = (day: string, body: string, base: string): Promise<void> =>
  queueSealed(`journal:${day}`, 'journal', { day, body, base }, (saved) => {
    if (!saved) return;
    if (atServer.has(day)) atServer.set(day, body);
    if (lock.value.open) void loadWeek(mondayOf(day));
  });

/** Save now what waited for a pause in the typing. */
export function flush(): void {
  for (const day of [...timers.keys()]) save(day);
  for (const day of [...blindTimers.keys()]) sealBlind(day);
}

// ---------- written without a connection, on a day that was not read ----------

/** What was written here on such a day: it goes to the end of the day. `was`: what was sent of it
 *  before, so a longer version takes its place. */
const blind = new Map<string, { id: string; text: string; was: string[] }>();
const blindTimers = new Map<string, number>();

/** This day can only be added to now: no connection, and its week was not read. */
export const isBlind = (start: string): boolean => isAway() && canSeal() && (!lock.value.open || !loaded.has(start));
export const blindText = (day: string): string => blind.get(day)?.text ?? '';

export function setBlind(day: string, text: string): void {
  const b = blind.get(day) ?? { id: newId().slice(0, 8), text: '', was: [] };
  blind.set(day, { ...b, text });
  bump();
  holdSave(`journalblind:${day}`, true);
  window.clearTimeout(blindTimers.get(day));
  blindTimers.set(
    day,
    window.setTimeout(() => sealBlind(day), SAVE_MS),
  );
}

function sealBlind(day: string): void {
  window.clearTimeout(blindTimers.get(day));
  blindTimers.delete(day);
  const b = blind.get(day);
  if (!b) return;
  const { id, text, was } = b;
  blind.set(day, { ...b, was: [...was, text].slice(-5) });
  const read = (saved: boolean) => {
    if (!saved) return;
    loaded.delete(mondayOf(day));
    if (lock.value.open) void loadWeek(mondayOf(day));
  };
  void queueSealed(`journal:${day}:${id}`, 'journal', { day, body: text, was }, read).finally(() => holdSave(`journalblind:${day}`, false));
}

/** With a PIN, what was written so does not stay on the page either. */
function dropBlind(): void {
  if (!blind.size || !(lock.value.known ? lock.value.pin : hadPin())) return;
  for (const day of [...blindTimers.keys()]) sealBlind(day);
  blind.clear();
  bump();
}
// Connected again: it joins its day, which can be read now.
onBack(() => {
  for (const day of [...blindTimers.keys()]) sealBlind(day);
  blind.clear();
  bump();
  if (onScreen) void readLock().catch(() => undefined);
});

/** Was a PIN set, as this device last heard it. */
const PIN_KEY = 'bento.journal.pin';
const hadPin = (): boolean => localStorage.getItem(PIN_KEY) !== 'no';
const keepPin = (on: boolean): void => localStorage.setItem(PIN_KEY, on ? 'yes' : 'no');
beforeLeave.add(flush);

// ---------- the journal elsewhere: Export, as text, deleted ----------

/** The journal is in Export everything (turning it on asks for the PIN). */
export async function setInExport(on: boolean, pin?: string): Promise<PinAnswer> {
  try {
    const out = await ask<{ inExport: boolean }>('/api/journal/in-export', send({ on, pin }, 'PUT'));
    lock.set({ ...lock.value, inExport: out.inExport });
    return { ok: true };
  } catch (err) {
    return pinAnswer(err);
  }
}

/** Download the whole journal as a text file. */
export async function exportText(pin?: string): Promise<PinAnswer> {
  try {
    flush();
    const { ticket } = await ask<{ ticket: string }>('/api/journal/ticket', send({ pin }));
    const a = document.createElement('a');
    a.href = `/api/journal/export.txt?t=${ticket}`;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return { ok: true };
  } catch (err) {
    return pinAnswer(err);
  }
}

/** Delete every day of the journal, for good. */
export async function deleteAll(pin?: string): Promise<PinAnswer> {
  try {
    for (const t of timers.values()) window.clearTimeout(t);
    timers.clear();
    await ask('/api/journal/delete', send({ pin }));
    days.clear();
    loaded.clear();
    orphans.clear();
    saving.clear();
    bump();
    return { ok: true };
  } catch (err) {
    return pinAnswer(err);
  }
}

/** Let this device open the journal without the PIN: gives what it has to keep (finger.ts). */
export const addDevice = (pin?: string) => ask<{ id: string; secret: string }>('/api/journal/devices', send({ pin }));

export async function dropDevice(id: string): Promise<void> {
  await call(`/api/journal/devices/${id}`, { method: 'DELETE' }).catch(() => undefined);
  lock.set({ ...lock.value, devices: lock.value.devices.filter((d) => d !== id) });
}

export const deviceAdded = (id: string): void => lock.set({ ...lock.value, devices: [...lock.value.devices, id] });

// ---------- locking by itself ----------

/** The page of the journal shows (JournalView), and when it last did. */
let onScreen = false;
let seenAt = 0;
let lastTick = Date.now();

/** The page of the journal comes or goes (another tab was opened). */
export function shows(on: boolean): void {
  onScreen = on;
  seenAt = Date.now();
  if (!on) {
    flush();
    dropBlind();
    if (prefs.value.lock === 0) lockNow();
  }
}

/** Every few seconds, and when the window comes back: is it time to lock? */
function tick(): void {
  const now = Date.now();
  // The clock jumped: the PC or the phone slept.
  const slept = now - lastTick > 90_000;
  lastTick = now;
  if (!lock.value.pin || !lock.value.open) return;
  if (slept && (TOUCH_DEVICE || prefs.value.lockHidden)) return lockNow();
  if (onScreen && document.visibilityState === 'visible') {
    seenAt = now;
    return;
  }
  if (prefs.value.lock === 0 ? !onScreen : now - seenAt > prefs.value.lock * 60_000) lockNow();
}

/** Bento leaves the screen: a phone always locks; a PC when the journal locks as soon as it is
 *  left, or when "Lock when Bento is minimized" is on. */
function away(): void {
  if (document.visibilityState === 'hidden' && (TOUCH_DEVICE || prefs.value.lockHidden || prefs.value.lock === 0)) {
    dropBlind();
    lockNow();
  } else tick();
}

/** While the plugin is on (index.tsx: start). Gives the function that stops it. */
export function watchLock(): () => void {
  const timer = window.setInterval(tick, 5000);
  const tray = () => (TOUCH_DEVICE || prefs.value.lockHidden || prefs.value.lock === 0) && lockNow();
  document.addEventListener('visibilitychange', away);
  // The Android app goes to the background; the window of the Windows app goes into the tray.
  window.addEventListener('bento-leave', tray);
  window.addEventListener('hq-flush', tray);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', away);
    window.removeEventListener('bento-leave', tray);
    window.removeEventListener('hq-flush', tray);
    // The plugin was turned off: nothing of the journal stays on the page.
    flush();
    if (lock.value.pin) lockNow();
  };
}
