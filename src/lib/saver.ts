import { ApiError } from './api';
import { allKept, draftsOf, onBack, pendingKeys, retry, sent, waiting } from './outbox';
import { Signal } from './signal';

/** The save state of the whole app, shown by the dot at the foot of the sidebar: green when the
 *  server has all changes, orange while it does not (on their way, or waiting for a connection:
 *  how many, and whether a new sign-in is needed), red when the server refused one. */
export type SaveState = { kind: 'saved' } | { kind: 'saving' } | { kind: 'waiting'; count: number; signin: boolean } | { kind: 'error'; reason: string };

export const saveState = new Signal<SaveState>({ kind: 'saved' });

type Job = () => Promise<unknown>;

let pending = 0;
/** What waits for a pause before it is saved, or is made ready for it (holdSave). */
const waits = new Set<string>();
let reason = '';
const failed = new Map<string, Job>();
/** Those of them that only had no connection: tried again by themselves. */
const unreached = new Set<string>();
/** Saves of the same thing go one after the other, so the last change is the one that stays. */
const chains = new Map<string, Promise<boolean>>();
/** The last save asked for of each thing. Each save sends the whole thing as it was then, so
 *  a save that fails while a newer one waits is not tried again: it would land after the newer
 *  one and put the older data back (until 1.76 a retry did that). */
const latest = new Map<string, Job>();

function publish(): void {
  const w = waiting.value;
  const refused = [...failed.keys()].some((k) => !unreached.has(k));
  const next: SaveState =
    refused || w.refused
      ? { kind: 'error', reason: refused ? reason : w.refused! }
      : w.away && (w.count || failed.size || w.away === 'signin')
        ? { kind: 'waiting', count: w.count + [...failed.keys()].filter((k) => !draftHas(k)).length, signin: w.away === 'signin' }
        : pending > 0 || waits.size > 0 || w.count > 0 || failed.size > 0
          ? { kind: 'saving' }
          : { kind: 'saved' };
  if (JSON.stringify(next) !== JSON.stringify(saveState.value)) saveState.set(next);
}
const draftHas = (key: string): boolean => draftsOf('').some(([k]) => k === key);
waiting.subscribe(publish);
// Connected again: what had no connection goes now.
onBack(() => {
  for (const key of [...unreached]) {
    const job = failed.get(key);
    if (job && latest.get(key) === job) void track(key, job);
    else unreached.delete(key);
  }
});

/** The window may close: the server has everything, or what it does not have yet is kept on this
 *  device and sent at the next start. (Settings keep themselves: lib/prefs.ts.) */
export const canLeave = (): boolean => pending === 0 && waits.size === 0 && [...failed.keys()].every((k) => k.startsWith('prefs:') || draftHas(k)) && allKept();

/** What a save tells when it is done, each time it is tried (also when it is tried again). */
const after = new WeakMap<Job, (saved: boolean) => void>();

async function run(key: string, job: Job): Promise<boolean> {
  let ok = false;
  try {
    await job();
    ok = true;
    failed.delete(key);
    unreached.delete(key);
    if (latest.get(key) === job) latest.delete(key);
  } catch (err) {
    // A newer save of the same thing is on its way: it has the newer data.
    if (latest.get(key) === job) {
      failed.set(key, job);
      if (err instanceof ApiError && (!err.status || err.status === 403 || err.status >= 500)) unreached.add(key);
      else unreached.delete(key);
      reason = err instanceof ApiError ? err.message : 'the change was not saved';
    }
  } finally {
    pending--;
    publish();
  }
  after.get(job)?.(ok);
  return ok;
}

/** Save one thing (key: what it is, for example "item:<id>"). Resolves to true when it is saved.
 *  The job sends the whole thing: a later save of the same key replaces it. `then` hears each
 *  try of this save, also a try again after it failed. */
export function track(key: string, job: Job, then?: (saved: boolean) => void): Promise<boolean> {
  if (then) after.set(job, then);
  failed.delete(key);
  unreached.delete(key);
  latest.set(key, job);
  pending++;
  publish();
  const next = (chains.get(key) ?? Promise.resolve(true)).then(() => run(key, job));
  const tracked = next.finally(() => {
    if (chains.get(key) === tracked) chains.delete(key);
  });
  chains.set(key, tracked);
  return next;
}

/** True while a save of a thing whose key starts so is on its way or failed: what this device has
 *  of it is newer than what the server has. */
export const unsaved = (prefix: string): boolean => [...latest.keys()].some((k) => k.startsWith(prefix)) || pendingKeys(prefix);

/** Waits until the saves of a thing that were asked for so far are done (not a save itself). */
export const settled = async (key: string): Promise<boolean> => (await (chains.get(key) ?? true)) && sent(key);

/** Work that shows as "saving" but is not tried again by itself (an image upload). */
export async function busy<T>(job: Promise<T>): Promise<T> {
  pending++;
  publish();
  try {
    return await job;
  } finally {
    pending--;
    publish();
  }
}

/** A change that is not saved yet and has no save on its way either: it waits for a pause (a canvas
 *  that is drawn on), or is still made ready (a picture). It counts as not saved, so Bento does not
 *  close over it. `on` false: a save took it over. */
export function holdSave(key: string, on: boolean): void {
  if (waits.has(key) === on) return;
  if (on) waits.add(key);
  else waits.delete(key);
  publish();
}

export function retryFailed(): void {
  // Only a save that is still the last one of its thing (a newer one already has the newer data).
  for (const [key, job] of [...failed]) if (latest.get(key) === job) void track(key, job);
  retry();
}

// Leaving the page while something is neither saved nor kept on this device: the browser asks first.
window.addEventListener('beforeunload', (e) => {
  if (!canLeave()) e.preventDefault();
});
