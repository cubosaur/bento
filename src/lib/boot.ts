import { api, net, type Boot } from './api';
import { email } from './app';
import { outboxClear } from './outbox';
import { unsaved } from './saver';
import type { Signal } from './signal';
import { BOOT_KEY, copyClear } from './store';

/* The start of Bento (version 1.11): who is signed in, and the lists that every page needs at
 * once (the tags, the linked calendars, which plugins are on). They come
 * from the copy on this device before the first paint (lib/store.ts), so the page can show at
 * once, and from the server a moment later.
 *
 * Each list is brought here by the part of Bento that owns it (`bootList`: lib/tags.ts, a
 * plugin's own file), so this file knows none of them by name. */

/** One list of the start data. */
export interface BootList<T> {
  /** Its name in the answer of /api/boot, and in the copy on this device. */
  key: string;
  get: () => T;
  set: (value: T) => void;
  /** Tells when it changed (the copy follows). */
  watch: (fn: () => void) => () => void;
  /** The keys of its saves start so (lib/saver.ts): while one of them is on its way, the list of
   *  this device is the newer one. */
  unsaved?: string;
  /** The list of the server with what waits here on top (lib/outbox.ts: overlay). */
  mine?: (theirs: T) => T;
  /** Nothing in it yet (without a copy: only then the answer of the server is taken). */
  empty?: (value: T) => boolean;
  /** Names that were learned, the newest first (lib/tagMemory.ts): what was learned on this
   *  device since the answer stays in front of what the server gives. */
  hints?: boolean;
}

// (Each list has a type of its own.)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const lists: BootList<any>[] = [];
/** Each list as the copy gave it: still the same thing means it was not changed here since. */
const kept = new Map<string, unknown>();
/** The hints as the server last gave them: what is in a list besides them was learned here. */
const serverHints = new Map<string, { text: string }[]>();
/** The server answered: from then on the copy follows every change. */
let watching = false;

function readCopy(): Record<string, unknown> | null {
  try {
    const c = JSON.parse(localStorage.getItem(BOOT_KEY) || 'null') as Record<string, unknown> | null;
    return c && typeof c === 'object' && typeof c.email === 'string' && c.email && Array.isArray(c.tags) ? c : null;
  } catch {
    return null;
  }
}

const copy = readCopy();
if (copy) email.set(copy.email as string);
net.mail = () => email.value;

/** True: this device had a copy, and the page starts with it. */
export const hadCopy = !!copy;

const sameKind = (a: unknown, b: unknown) => !!a && typeof a === 'object' && Array.isArray(a) === Array.isArray(b);
const isEmpty = (v: unknown) => (Array.isArray(v) ? v.length === 0 : !v || Object.keys(v as object).length === 0);

function keep(): void {
  try {
    const out: Record<string, unknown> = { email: email.value };
    for (const l of lists) out[l.key] = l.hints ? (l.get() as unknown[]).slice(0, 800) : l.get();
    localStorage.setItem(BOOT_KEY, JSON.stringify(out));
  } catch {
    /* no storage: the next start asks the server first */
  }
}

/** A list of the start data: it gets what the copy on this device has of it at once, and what
 *  the server says a moment later. Call it where the list is made (when its file is loaded). */
export function bootList<T>(list: BootList<T>): void {
  lists.push(list);
  const value = copy?.[list.key];
  if (sameKind(value, list.get())) {
    list.set(value as T);
    kept.set(list.key, list.get());
  }
  if (watching) list.watch(keep);
}

/** The same for a list that is a Signal. */
export const bootSignal = <T>(key: string, signal: Signal<T>, more: Partial<BootList<T>> = {}): void => bootList({ key, get: () => signal.value, set: (v) => signal.set(v), watch: signal.subscribe, ...more });

function startWatching(): void {
  keep();
  if (watching) return;
  watching = true;
  for (const l of lists) l.watch(keep);
}

/** Initial bootFromServer has run (even if offline): bootAgain may run afterwards. */
let booted = false;
/** When the server last answered (Date.now()); 0: needs a fresh read on next focus. */
let readAt = 0;
let reading = false;
/** Back in the window after this long: asked again. */
const AGAIN_MS = 60_000;

/** A list as the server has it. What this device changed and has not sent yet stays. */
function take(l: BootList<unknown>, theirs: unknown): void {
  if (l.mine) l.set(l.mine(theirs));
  else if (!(l.unsaved && unsaved(l.unsaved))) l.set(theirs);
}

/** The names of the server, with what was learned here since in front. */
function withMine<T extends { text: string }>(now: T[], before: T[], server: T[]): T[] {
  const mine = now.filter((h) => !before.includes(h));
  const key = (h: T) => h.text.toLowerCase().trim();
  return [...mine, ...server.filter((h) => !mine.some((m) => key(m) === key(h)))];
}

/** What the server says. It replaces the copy; from then on the copy follows every change. */
export async function bootFromServer(): Promise<Boot> {
  reading = true;
  try {
    const boot = await api.boot();
    if (hadCopy && email.value !== boot.email) {
      // Another person than the one of the copy: nothing of it may show or be sent.
      await Promise.all([copyClear(), outboxClear()]);
      location.reload();
      return new Promise<Boot>(() => undefined);
    }
    const given = boot as unknown as Record<string, unknown>;
    for (const l of lists) {
      // (A Worker that is older than this page does not send every list.)
      const theirs = given[l.key];
      if (theirs === undefined || theirs === null) continue;
      if (l.hints) {
        // What was learned here since the start stays in front.
        l.set(withMine(l.get() as { text: string }[], (kept.get(l.key) as { text: string }[] | undefined) ?? [], theirs as { text: string }[]));
        serverHints.set(l.key, theirs as { text: string }[]);
        continue;
      }
      // The list of the server, unless it was changed here while the answer was on its way.
      if (kept.has(l.key) ? l.get() === kept.get(l.key) : (l.empty ?? isEmpty)(l.get())) take(l, theirs);
    }
    email.set(boot.email);
    readAt = Date.now();
    startWatching();
    return boot;
  } catch (err) {
    // No connection: what is changed now is in the copy of the next start too.
    if (hadCopy) startWatching();
    throw err;
  } finally {
    reading = false;
    booted = true;
  }
}

/** Back in the window after a while (1.76): the lists are asked for again, as the weeks are. Each
 *  list takes the server's, unless it was changed here since the question or a save of it has
 *  not reached the server. Until 1.76 they were read only at the start: a window that stayed
 *  open for days (in the tray) did not see what the phone changed, and wrote its old lists back
 *  over it with the next change. */
export async function bootAgain(): Promise<void> {
  if (reading || !booted || (readAt > 0 && Date.now() - readAt < AGAIN_MS)) return;
  reading = true;
  readAt = Date.now();
  const asked = new Map(lists.map((l) => [l.key, l.get() as unknown]));
  try {
    const boot = await api.boot();
    if (email.value && email.value !== boot.email) {
      await Promise.all([copyClear(), outboxClear()]);
      location.reload();
      return;
    }
    const given = boot as unknown as Record<string, unknown>;
    for (const l of lists) {
      const theirs = given[l.key];
      if (theirs === undefined || theirs === null) continue;
      if (l.hints) {
        l.set(withMine(l.get() as { text: string }[], serverHints.get(l.key) ?? (kept.get(l.key) as { text: string }[] | undefined) ?? [], theirs as { text: string }[]));
        serverHints.set(l.key, theirs as { text: string }[]);
      } else if (l.get() === asked.get(l.key)) take(l, theirs);
    }
    email.set(boot.email);
    if (!watching) startWatching();
  } catch {
    /* not reached: the next return to the window asks again */
    readAt = 0;
  } finally {
    reading = false;
  }
}
