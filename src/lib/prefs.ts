import { api, type PrefEntry } from './api';
import { bootList } from './boot';
import { onWindows, tellWindows } from './outbox';
import { track, unsaved } from './saver';
import { Signal } from './signal';

/* The settings of the person are one for all devices (since version 1.114). Every choice of
 * Settings is a setting here: a name ("look.theme", "journal.font") and a value. The server keeps them in one record (`meta`, key `prefs`, sent with
 * /api/boot, saved by PUT /api/prefs), each with the number of its last change.
 *
 * The part of Bento that owns a setting registers it (`synced`): how to read it, how to set it
 * here, and which values it may have. It still keeps it on this device as before (the theme is
 * read before the first paint), and the server's value comes over it:
 *  - a change made here is sent at once (`share`) and wins over what the server said before it;
 *  - a value of the server is taken when its number is newer than the one this device knows, and
 *    not while a change of this device is on its way or failed (`dirty`, kept on the device so a
 *    reload does not lose it);
 *  - a setting the server has no value of yet gets the choice of the first device that had one
 *    of its own (`stored`): until 1.114 each device kept its own.
 * What is only a view (a fold, a filter, the page that was open, the line between the days and
 * the weekly notes) is not a setting and stays on each device. */

export interface Synced<T> {
  name: string;
  /** Its value here; undefined while it is not known yet (the Windows app answers later). */
  get: () => T | undefined;
  /** Sets it here and keeps it on this device, without sending it back. */
  apply: (value: T) => void;
  /** The value when it is one this setting may have, else undefined (another version of the page). */
  parse: (value: unknown) => T | undefined;
  /** This device has a choice of its own: sent once when the server has no value yet. */
  stored?: () => boolean;
}

const SYNC_KEY = 'bento.prefs';

interface Known {
  /** The number of the last change of each setting that this device has. */
  n: Record<string, number>;
  /** Changed here, not yet on the server; and when (Date.now()). */
  dirty: string[];
  at: Record<string, number>;
}

function readKnown(): Known {
  try {
    const k = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null') as Partial<Known> | null;
    return {
      n: k?.n && typeof k.n === 'object' ? k.n : {},
      dirty: Array.isArray(k?.dirty) ? k.dirty.filter((d): d is string => typeof d === 'string') : [],
      at: k?.at && typeof k.at === 'object' ? k.at : {},
    };
  } catch {
    return { n: {}, dirty: [], at: {} };
  }
}

const known = readKnown();
function keepKnown(): void {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify(known));
  } catch {
    /* no storage: the server's value counts at the next start */
  }
}

// (Each setting has a type of its own.)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const settings = new Map<string, Synced<any>>();
/** The settings as the server last gave them (at the start: as it gave them the time before). */
const server = new Signal<Record<string, PrefEntry>>({});
/** The server has answered in this page (not only the copy of the time before). */
let answered = false;
let registering = false;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const saveKey = (name: string) => `prefs:${name}`;

/** The settings sent in one task go in one request. */
let wave: { set: Record<string, unknown>; done: Promise<Record<string, PrefEntry>> } | null = null;
function inWave(name: string, value: unknown): Promise<PrefEntry | undefined> {
  if (!wave) {
    const w: { set: Record<string, unknown>; done: Promise<Record<string, PrefEntry>> } = { set: {}, done: Promise.resolve({}) };
    w.done = new Promise((r) => setTimeout(r, 0)).then(() => {
      if (wave === w) wave = null;
      return api.putPrefs(w.set, Object.fromEntries(Object.keys(w.set).map((n) => [n, Math.max(0, Date.now() - (known.at[n] ?? Date.now()))])));
    });
    wave = w;
  }
  wave.set[name] = value;
  return wave.done.then((res) => res[name]);
}

function send(name: string, value: unknown): void {
  if (!known.dirty.includes(name)) {
    known.dirty.push(name);
    keepKnown();
  }
  void track(saveKey(name), async () => {
    const entry = await inWave(name, value);
    if (!entry) return;
    known.n[name] = Math.max(known.n[name] ?? 0, entry.n);
    // (A newer change waits: it stays dirty until that one is on the server.)
    const s = settings.get(name);
    if (!s || same(s.get(), value)) {
      known.dirty = known.dirty.filter((d) => d !== name);
      delete known.at[name];
    }
    keepKnown();
    // Changed on another device after it was changed here, without a connection: that one counts.
    const theirs = s && same(s.get(), value) && !same(entry.v, value) ? s.parse(entry.v) : undefined;
    if (theirs !== undefined) s!.apply(theirs);
  });
}

/** One setting against what the server says. */
function take(s: Synced<unknown>): void {
  if (unsaved(saveKey(s.name))) return;
  if (known.dirty.includes(s.name)) {
    // Changed here before the page was closed, and never sent: it goes now.
    const v = s.get();
    if (v !== undefined) send(s.name, v);
    return;
  }
  const entry = server.value[s.name];
  if (entry) {
    if (entry.n <= (known.n[s.name] ?? 0)) return;
    known.n[s.name] = entry.n;
    keepKnown();
    const v = s.parse(entry.v);
    if (v !== undefined && !same(v, s.get())) s.apply(v);
  } else if (answered && s.stored?.()) {
    const v = s.get();
    if (v !== undefined) send(s.name, v);
  }
}

registering = true;
bootList<Record<string, PrefEntry>>({
  key: 'prefs',
  get: () => server.value,
  set: (value) => {
    server.set(value && typeof value === 'object' && !Array.isArray(value) ? value : {});
    if (!registering) answered = true;
    for (const s of settings.values()) take(s);
  },
  watch: server.subscribe,
});
registering = false;

/** A setting that is one for all devices. Call it where the setting is made (when its file loads). */
export function synced<T>(s: Synced<T>): void {
  settings.set(s.name, s);
  take(s as Synced<unknown>);
}

/** The setting was changed here: its value now goes to the server. */
export function share(name: string): void {
  const s = settings.get(name);
  const v = s?.get();
  if (!s || v === undefined) return;
  known.at[name] = Date.now();
  tellWindows('pref', { name, value: v });
  send(name, v);
}
// Another window changed one: it is so here too (that window saves it).
onWindows('pref', (data) => {
  const { name, value } = data as { name: string; value: unknown };
  const s = settings.get(name);
  const v = s?.parse(value);
  if (v !== undefined && !same(v, s!.get())) s!.apply(v);
});

/** The fields of a setting that is kept as one object on this device (the choices of the
 *  journal): each field is a setting of its own ("journal.font"), so a change of one field on a
 *  device leaves the others as they are. `tidy` makes a whole object of what was kept, as the
 *  file reads it; a field whose value it changes is not a value that field may have. Gives what
 *  shares the fields of a change. */
export function syncedFields<T extends object>(prefix: string, signal: Signal<T>, keep: (change: Partial<T>) => void, tidy: (kept: Partial<T>) => T, stored: () => boolean): (change: Partial<T>) => void {
  for (const field of Object.keys(signal.value) as (keyof T & string)[]) {
    synced<T[keyof T]>({
      name: `${prefix}.${field}`,
      get: () => signal.value[field],
      apply: (value) => keep({ [field]: value } as Partial<T>),
      parse: (value) => {
        const whole = tidy({ ...signal.value, [field]: value });
        return same(whole[field], value) ? whole[field] : undefined;
      },
      stored,
    });
  }
  return (change) => {
    for (const field of Object.keys(change)) share(`${prefix}.${field}`);
  };
}

/** True when this device has a value under this key. */
export function hasKept(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}
