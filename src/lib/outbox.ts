import { ApiError, call, net } from './api';
import { Signal } from './signal';
import type { Changes } from './store';

/* The list of changes (since version 2.0).
 *
 * Every change is written into a list on this device first, and then sent to the server. Without
 * a connection it waits there, also over a restart, and Bento goes on as always; it is sent as
 * soon as the server answers again. The save dot says how many wait.
 *
 *  - `queue` takes a change of one thing: the whole thing as it is now, and how it was (`before`).
 *    A later change of the same thing takes the place of one that still waits. What is sent says
 *    which fields changed and how long ago, so the server can keep what another device changed on
 *    the same thing meanwhile (worker/merge.ts).
 *  - `draft` keeps what a part of Bento sends in its own way (the weekly notes, a canvas): only
 *    that it waits, and what.
 *  - A part that shows such things says so (`own`): it hears what another window changed, what the
 *    server made of a change, and lays what still waits over what it reads (`overlay`).
 *
 * What is behind a PIN is never written here as it is: it is sealed (lib/seal.ts), and only the
 * server can open it. */

const DB_NAME = 'bento-outbox';
const CHANGES = 'changes';
const DRAFTS = 'drafts';

interface Entry {
  /** Their order: the time (µs) they came in. */
  n: number;
  /** The window that sends it. A window that opens takes over what a closed one left. */
  win: string;
  /** Who was signed in. */
  mail: string;
  key: string;
  method: string;
  path: string;
  body: unknown;
  /** A picture: its type; the body is a Blob. */
  type?: string;
  /** It counts on everything before it, and what comes after counts on it (a tag, a repeat). */
  alone: boolean;
  /** When each field was changed (Date.now()). Not there: all of it, at `at`. */
  fields?: Record<string, number>;
  /** The longer texts, lists and maps as they were before the first change that waits. */
  base?: Record<string, unknown>;
  at: number;
  /** The server does not take it: its reason. */
  refused?: string;
  /** How often the server failed on it. */
  tries?: number;
}

interface Live extends Entry {
  running: boolean;
  kept: Promise<unknown>;
  then: ((saved: boolean, answer?: unknown) => void)[];
  waiting: ((saved: boolean) => void)[];
}

export interface Send {
  method?: 'PUT' | 'DELETE' | 'POST';
  path: string;
  body?: unknown;
  type?: string;
  /** The thing as it was: only what differs counts as changed. Not given: all of it. */
  before?: object | null;
  /** Fields with a longer text, a list or a map: when another device changed it too, both changes
   *  are kept, so the server is told how it was. */
  both?: string[];
  alone?: boolean;
}

const WIN = crypto.randomUUID?.() ?? String(Math.random());
/** This browser (or app), for the server: its own changes come in the order they were made. */
export const DEVICE: string = (() => {
  try {
    const kept = localStorage.getItem('bento.device');
    if (kept) return kept;
    const id = (crypto.randomUUID?.() ?? String(Math.random()).slice(2)).slice(0, 13);
    localStorage.setItem('bento.device', id);
    return id;
  } catch {
    return WIN.slice(0, 13);
  }
})();
let list: Live[] = [];
const drafts = new Map<string, unknown>();
/** What other windows changed and have not sent yet: key → value. */
const elsewhere = new Map<string, unknown>();

/** What waits: how many things, why, and whether all of it is written on this device. */
export interface Waiting {
  count: number;
  /** The server cannot be reached ('offline'), or wants a new sign-in; null: it is being sent. */
  away: 'offline' | 'signin' | null;
  refused: string | null;
}
export const waiting = new Signal<Waiting>({ count: 0, away: null, refused: null });
let away: Waiting['away'] = null;
/** The server cannot be asked now. */
export const isAway = (): boolean => away !== null;
/** This browser keeps nothing (a private window): what waits is lost with the page. */
let noStorage = false;
let writing = 0;

function publish(): void {
  // (A picture goes with the thing that shows it: that one counts.)
  const keys = new Set([...list.map((e) => e.key).filter((k) => !k.startsWith('media:')), ...drafts.keys()]);
  const refused = list.find((e) => e.refused)?.refused ?? null;
  const w = waiting.value;
  if (w.count !== keys.size || w.away !== away || w.refused !== refused) waiting.set({ count: keys.size, away, refused });
}

/** Everything that waits is written on this device: the window may close. */
export const allKept = (): boolean => (!list.length && !drafts.size) || (!noStorage && !writing);

// ---------- on this device ----------

let opening: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  return (opening ??= new Promise((resolve) => {
    const none = () => {
      noStorage = true;
      resolve(null);
    };
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(CHANGES, { keyPath: 'n' });
        req.result.createObjectStore(DRAFTS);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = none;
      req.onblocked = none;
    } catch {
      none();
    }
  }));
}

async function store<T>(name: string, mode: IDBTransactionMode, job: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const db = await open();
  if (!db) return undefined;
  if (mode === 'readwrite') writing++;
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(name, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
      const req = job(tx.objectStore(name));
      if (mode === 'readonly') req.onsuccess = () => resolve(req.result);
      else tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    // (No room on the disk: it is still sent while the window is open.)
    noStorage = mode === 'readwrite' || noStorage;
    return undefined;
  } finally {
    if (mode === 'readwrite') writing--;
  }
}

const plain = (e: Live): Entry => {
  const { running: _r, kept: _k, then: _t, waiting: _w, ...rest } = e;
  return rest;
};
const keepEntry = (e: Live): void => void (e.kept = store(CHANGES, 'readwrite', (s) => s.put(plain(e))));
const forget = (e: Live): void => void e.kept.then(() => store(CHANGES, 'readwrite', (s) => s.delete(e.n)));

// ---------- who shows what ----------

export interface Owner {
  /** The thing is so now (null: gone), and is not to be saved again. 'window': another window
   *  changed it. 'answer': the server made something else of `sent` (what this device sent),
   *  because another device had changed the thing too. */
  apply?: (id: string, value: unknown, how: 'window' | 'answer', sent?: unknown) => void;
  /** What of this device is newer than an answer of the server (lib/store.ts). */
  changes?: Changes;
  /** The id in `changes`, where that is not the id in the key. */
  as?: (id: string) => string;
}
const owners = new Map<string, Owner>();
const splitKey = (key: string): [string, string] => {
  const at = key.indexOf(':') + 1;
  return [key.slice(0, at), key.slice(at)];
};
const ownerOf = (key: string): [Owner | undefined, string] => {
  const [prefix, id] = splitKey(key);
  return [owners.get(key) ?? owners.get(prefix), id];
};

/** This part shows the things whose keys start so ("item:"), or the one with this key. */
export function own(prefix: string, owner: Owner): void {
  owners.set(prefix, owner);
  for (const e of list) if (e.key.startsWith(prefix)) begin(e);
}

const begun = new WeakSet<Live>();
/** What was left from before a restart counts as changed here, as what is changed now. */
function begin(e: Live): void {
  const [owner, id] = ownerOf(e.key);
  if (!owner?.changes || begun.has(e)) return;
  begun.add(e);
  e.then.push(owner.changes.begin(owner.as?.(id) ?? id));
}

/** What waits of the things whose keys start so: id → the thing (null: deleted). */
export function pendingOf(prefix: string): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const [key, value] of elsewhere) if (key.startsWith(prefix)) out.set(key.slice(prefix.length), value);
  for (const e of list) if (e.key.startsWith(prefix) && !e.refused) out.set(e.key.slice(prefix.length), e.method === 'DELETE' ? null : e.body);
  return out;
}

/** A list as it was read, with what waits here on top. `take` makes a thing of what is sent
 *  (undefined: it does not belong into this list). */
export function overlay<T extends { id: string }>(prefix: string, read: readonly T[], take: (sent: unknown, was: T | undefined, id: string) => T | undefined): T[] {
  const mine = pendingOf(prefix);
  if (!mine.size) return read as T[];
  const out = read.filter((x) => !mine.has(x.id));
  const by = new Map(read.map((x) => [x.id, x]));
  for (const [id, sent] of mine) {
    const x = sent === null ? undefined : take(sent, by.get(id), id);
    if (x) out.push(x);
  }
  return out;
}

export const pendingKeys = (prefix: string): boolean => list.some((e) => e.key.startsWith(prefix) && !e.refused) || [...drafts.keys()].some((k) => k.startsWith(prefix)) || [...elsewhere.keys()].some((k) => k.startsWith(prefix));

/** The things of one kind as this device last had them from the server or sent them there: what a
 *  change is measured against (`before` of `queue`). */
export class Shadow<T extends { id: string }> {
  private last = new Map<string, T>();
  /** The server, or the copy on this device, gave these. */
  saw(list: readonly T[]): void {
    for (const x of list) this.last.set(x.id, x);
  }
  set(id: string, x: T | null): void {
    if (x) this.last.set(id, x);
    else this.last.delete(id);
  }
  /** This one is sent now: how it was before (null: not there). */
  next(x: T): T | null {
    const was = this.last.get(x.id) ?? null;
    this.last.set(x.id, x);
    return was;
  }
}

/** Resolves when nothing of this key is on its way: true when it is at the server. */
export function sent(key: string): Promise<boolean> {
  const last = [...list].reverse().find((e) => e.key === key);
  if (!last) return Promise.resolve(true);
  if (last.refused || (away && !last.running)) return Promise.resolve(false);
  return new Promise((r) => last.waiting.push(r));
}

// ---------- other windows ----------

type Word = { t: 'change'; key: string; value: unknown } | { t: 'sent'; key: string; saved: boolean } | { t: 'hello' } | { t: 'news'; what: string; data: unknown };
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('bento') : null;
const say = (w: Word): void => channel?.postMessage(w);
const fromElsewhere = new Map<string, ((saved: boolean) => void)[]>();
const newsOf = new Map<string, Set<(data: unknown) => void>>();

/** Tell the other windows something that is no change of a thing (a week was read again). */
export const tellWindows = (what: string, data?: unknown): void => say({ t: 'news', what, data });
export function onWindows(what: string, fn: (data: unknown) => void): () => void {
  const set = newsOf.get(what) ?? new Set();
  newsOf.set(what, set);
  set.add(fn);
  return () => void set.delete(fn);
}

channel?.addEventListener('message', ({ data }: MessageEvent<Word>) => {
  if (data.t === 'news') return void newsOf.get(data.what)?.forEach((fn) => fn(data.data));
  if (data.t === 'hello') return void list.forEach((e) => !e.type && say({ t: 'change', key: e.key, value: e.method === 'DELETE' ? null : e.body }));
  const [owner, id] = ownerOf(data.key);
  if (data.t === 'change') {
    elsewhere.set(data.key, data.value);
    if (owner?.changes) fromElsewhere.set(data.key, [...(fromElsewhere.get(data.key) ?? []), owner.changes.begin(owner.as?.(id) ?? id)]);
    owner?.apply?.(id, data.value, 'window');
    return;
  }
  elsewhere.delete(data.key);
  fromElsewhere.get(data.key)?.forEach((done) => done(data.saved));
  fromElsewhere.delete(data.key);
});

// ---------- a change ----------

/** The same value (of two objects: with their fields in the same order). */
export const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
let lastN = 0;

/** Save one thing (`key`: what it is, "item:<id>"). It is on the list at once and sent as soon as
 *  it can be. Resolves to true when the server has it, to false when it waits. `then` hears each
 *  try. */
export function queue(key: string, send: Send, then?: (saved: boolean, answer?: unknown) => void): Promise<boolean> {
  const now = Date.now();
  const body = send.body as Record<string, unknown> | undefined;
  let fields: Record<string, number> | undefined;
  let base: Record<string, unknown> | undefined;
  if (send.before && body) {
    const was = send.before as Record<string, unknown>;
    fields = {};
    for (const f of Object.keys(body)) if (!equal(body[f] ?? null, was[f] ?? null)) fields[f] = now;
    for (const f of send.both ?? []) if (fields[f] && was[f] !== undefined) (base ??= {})[f] = was[f];
  }
  lastN = Math.max(now * 1000, lastN + 1);
  const e: Live = { n: lastN, win: WIN, mail: net.mail(), key, method: send.method ?? 'PUT', path: send.path, body: send.body, type: send.type, alone: !!send.alone, fields, base, at: now, running: false, kept: Promise.resolve(), then: then ? [then] : [], waiting: [] };

  // The one before of the same thing that still waits: this one has all of it, too.
  for (let i = list.length - 1; i >= 0; i--) {
    const old = list[i];
    if (old.key !== key) {
      if (e.alone || old.alone) break;
      continue;
    }
    if (old.running || (old.alone && !old.refused)) break;
    e.then.unshift(...old.then);
    e.waiting.push(...old.waiting);
    if (e.method !== 'DELETE' && old.method !== 'DELETE') {
      // (One of them was all of it: so is this one.)
      e.fields = e.fields && old.fields ? { ...old.fields, ...e.fields } : undefined;
      if (old.base || e.base) e.base = { ...e.base, ...old.base };
      // ("Also for the later tasks" of the one before still holds.)
      if ((old.body as { spread?: boolean } | undefined)?.spread) e.body = { ...(e.body as object), spread: true };
    }
    list.splice(i, 1);
    forget(old);
    break;
  }
  list.push(e);
  keepEntry(e);
  if (!e.type) say({ t: 'change', key, value: e.method === 'DELETE' ? null : send.body });
  publish();
  const done = new Promise<boolean>((r) => e.waiting.push(r));
  pump();
  return done;
}

const settle = (e: Live, saved: boolean): void => {
  for (const r of e.waiting.splice(0)) r(saved);
};

const AT_ONCE = 6;

function pump(): void {
  if (!started) return;
  let running = list.filter((e) => e.running).length;
  // Not reached a moment ago: one of them asks first.
  const most = away ? 1 : AT_ONCE;
  for (let i = 0; i < list.length && running < most; i++) {
    const e = list[i];
    if (e.running || e.refused) continue;
    if (list.slice(0, i).some((p) => !p.refused && (p.key === e.key || p.alone || e.alone))) continue;
    running++;
    void transmit(e);
  }
}

async function transmit(e: Live): Promise<void> {
  e.running = true;
  const now = Date.now();
  const ages = e.fields && Object.fromEntries(Object.entries(e.fields).map(([f, at]) => [f, Math.max(0, now - at)]));
  const headers: Record<string, string> = { 'X-Bento-Device': DEVICE, 'X-Bento-Age': String(Math.max(0, now - e.at)) };
  if (ages) headers['X-Bento-Ages'] = JSON.stringify(ages);
  if (e.type) headers['Content-Type'] = e.type;
  const body = e.type ? (e.body as Blob) : e.body === undefined ? undefined : JSON.stringify(e.base ? { ...(e.body as object), _base: e.base } : e.body);
  try {
    const answer = await call<unknown>(e.path, { method: e.method, body, headers });
    list = list.filter((x) => x !== e);
    forget(e);
    reached();
    for (const t of e.then) t(true, answer);
    say({ t: 'sent', key: e.key, saved: true });
    const [owner, id] = ownerOf(e.key);
    // (Changed again meanwhile: the next answer counts.)
    if (owner?.apply && !list.some((x) => x.key === e.key)) {
      const got = answer as Record<string, unknown> | null;
      if (got?.gone) owner.apply(id, null, 'answer', e.body);
      else if (got?.kept) owner.apply(id, got.kept, 'answer', null);
      else if (got && e.method !== 'DELETE' && Object.entries((e.body ?? {}) as object).some(([f, v]) => f in got && !equal(v ?? null, got[f] ?? null))) owner.apply(id, got, 'answer', e.body);
    }
    settle(e, true);
  } catch (err) {
    e.running = false;
    const status = err instanceof ApiError ? err.status : 0;
    e.tries = (e.tries ?? 0) + (status >= 500 ? 1 : 0);
    if (!status || [401, 403, 408, 429].includes(status) || (status >= 500 && e.tries < 6)) {
      setAway(net.signin() ? 'signin' : 'offline');
      for (const t of e.then) t(false);
      settle(e, false);
      // (Not on to the next one: `nudge` tries again after a while.)
      return publish();
    } else {
      // Tried again at the next start; the second time it is let go, and the person hears it.
      const again = !!e.refused || keptRefused.delete(e.n);
      e.refused = err instanceof ApiError ? err.message : 'the change was not saved';
      if (again) {
        list = list.filter((x) => x !== e);
        forget(e);
        lost?.(e.refused);
      } else keepEntry(e);
      say({ t: 'sent', key: e.key, saved: false });
    }
    for (const t of e.then) t(false);
    settle(e, false);
  }
  publish();
  pump();
}

/** The server refused these before a restart. */
const keptRefused = new Set<number>();
let lost: ((why: string) => void) | null = null;
/** Hears of a change that cannot be saved and is given up. */
export const onLost = (fn: (why: string) => void): void => void (lost = fn);

/** Try again what the server refused. */
export function retry(): void {
  for (const e of list) if (e.refused) e.refused = undefined;
  nudge();
}

// ---------- drafts ----------

/** Something of this key waits, and how to go on with it after a restart (null: it is sent). */
export function draft(key: string, value: unknown): void {
  if (value === null) {
    if (!drafts.delete(key)) return;
    void store(DRAFTS, 'readwrite', (s) => s.delete(key));
  } else {
    drafts.set(key, value);
    void store(DRAFTS, 'readwrite', (s) => s.put({ win: WIN, mail: net.mail(), value }, key));
  }
  publish();
}
export const draftsOf = <T>(prefix: string): [string, T][] => [...drafts].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v as T]);

// ---------- connected or not ----------

let timer = 0;
let steps = 0;
const WAIT_MS = [3000, 5000, 10_000, 20_000, 30_000];
const again = new Set<() => void>();
/** Runs each time the server answers again after it could not be reached. */
export const onBack = (fn: () => void): (() => void) => {
  again.add(fn);
  return () => void again.delete(fn);
};

export function setAway(why: 'offline' | 'signin'): void {
  away = why;
  publish();
  // (Several that were on their way fail together: that is one try.)
  if (timer) return;
  timer = window.setTimeout(() => {
    timer = 0;
    nudge();
  }, WAIT_MS[Math.min(steps++, WAIT_MS.length - 1)]);
}

/** The server answered. */
export function reached(): void {
  if (!away) return;
  away = null;
  steps = 0;
  window.clearTimeout(timer);
  timer = 0;
  publish();
  for (const fn of again) fn();
  pump();
}

/** Look now whether the server is there: with what waits, else with a small question. */
export function nudge(): void {
  if (!away) return pump();
  if (list.some((e) => !e.refused && !e.running)) return pump();
  void call('/api/me').then(reached, () => setAway(net.signin() ? 'signin' : 'offline'));
}

net.reached = reached;
net.missed = () => {
  if (!away) setAway(net.signin() ? 'signin' : 'offline');
};
window.addEventListener('online', () => {
  steps = 0;
  nudge();
});
window.addEventListener('offline', () => setAway('offline'));
window.addEventListener('focus', () => away && nudge());
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && away && nudge());

// ---------- the start ----------

let started = false;
/** The lock a window holds while it is open: what it has on the list is its own to send. */
const lockName = (win: string) => `bento-window-${win}`;

async function openWindows(): Promise<Set<string> | null> {
  if (!navigator.locks) return null;
  const q = await navigator.locks.query();
  return new Set((q.held ?? []).map((l) => l.name ?? '').filter((n) => n.startsWith('bento-window-')));
}

/** Take over what a window that is closed now left on the list. (One window at a time.) */
const adopt = (): Promise<void> => (navigator.locks ? navigator.locks.request('bento-adopt', adoptNow) : adoptNow());
async function adoptNow(): Promise<void> {
  const [entries, keys, kept, windows] = await Promise.all([
    store<Entry[]>(CHANGES, 'readonly', (s) => s.getAll()),
    store<IDBValidKey[]>(DRAFTS, 'readonly', (s) => s.getAllKeys()),
    store<{ win: string; mail: string; value: unknown }[]>(DRAFTS, 'readonly', (s) => s.getAll()),
    openWindows(),
  ]);
  const left = (win: string) => win !== WIN && !(windows?.has(lockName(win)) ?? false);
  const mail = net.mail();
  const found: Live[] = [];
  for (const e of entries ?? []) {
    if (!left(e.win) || list.some((x) => x.n === e.n)) continue;
    // Changes of another person who was signed in here: not for this one's Bento.
    if (mail && e.mail && e.mail !== mail) {
      void store(CHANGES, 'readwrite', (s) => s.delete(e.n));
      continue;
    }
    if (e.refused) keptRefused.add(e.n);
    const live: Live = { ...e, refused: undefined, win: WIN, running: false, kept: Promise.resolve(), then: [], waiting: [] };
    found.push(live);
    elsewhere.delete(e.key);
  }
  list = [...found, ...list].sort((a, b) => a.n - b.n);
  for (const e of found) {
    keepEntry(e);
    begin(e);
  }
  await Promise.all(found.map((e) => e.kept));
  (keys ?? []).forEach((k, i) => {
    const d = kept?.[i];
    const key = String(k);
    if (!d || !left(d.win) || drafts.has(key)) return;
    if (mail && d.mail && d.mail !== mail) return void store(DRAFTS, 'readwrite', (s) => s.delete(key));
    drafts.set(key, d.value);
    void store(DRAFTS, 'readwrite', (s) => s.put({ win: WIN, mail, value: d.value }, key));
  });
  publish();
}

/** The list of the time before is read. What the page reads waits for it, so nothing that was
 *  changed here shows as it was before. */
export const ready: Promise<void> = (async () => {
  if (navigator.locks) await new Promise<void>((held) => void navigator.locks.request(lockName(WIN), () => (held(), new Promise<void>(() => undefined))));
  await adopt().catch(() => undefined);
  started = true;
  say({ t: 'hello' });
  pump();
})();
net.ready = ready;
// A window that was closed while this one stays open.
window.setInterval(() => void adopt().then(pump, () => undefined), 60_000);

/** Another person signed in: nothing of the one before is sent. */
export async function outboxClear(): Promise<void> {
  list = [];
  drafts.clear();
  await store(CHANGES, 'readwrite', (s) => s.clear());
  await store(DRAFTS, 'readwrite', (s) => s.clear());
  publish();
}
