/* The copy of Bento on this device (version 1.11).
 *
 * The data of Bento is at Cloudflare. To open fast, the page also keeps a copy of what it last
 * saw in the storage of the browser (in the Windows app: the browser data of the app): the
 * weeks, the events, the files of the linked calendars, the notes. At a start the
 * page shows the copy at once and asks the server at the same time; what the server answers
 * replaces the copy. Without a connection the page goes on with it, and what is changed then waits
 * in a list of its own (lib/outbox.ts). The copy is never the truth, and it can be thrown away at
 * any time (Settings, Data). The secret address of a calendar is not in it: the page never has it. */

const DB_NAME = 'bento-copy';
const STORE = 'kv';

let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  return (opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      // A private window, or storage that is off: Bento works without the copy.
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}

function run<T>(mode: IDBTransactionMode, job: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) return resolve(undefined);
        try {
          const req = job(db.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

export const copyGet = <T>(key: string): Promise<T | undefined> => run<T>('readonly', (s) => s.get(key) as IDBRequest<T>);
export const copyPut = (key: string, value: unknown): void => void run('readwrite', (s) => s.put(value, key));
/** Several at once: `null` deletes. */
export const copyPutAll = (entries: [string, unknown][]): Promise<unknown> =>
  run('readwrite', (s) => {
    for (const [key, value] of entries) if (value === null) s.delete(key);
    else s.put(value, key);
    return s.count();
  });
export const copyDelete = (key: string): void => void run('readwrite', (s) => s.delete(key));
export const copyKeys = (): Promise<string[]> => run('readonly', (s) => s.getAllKeys()).then((keys) => (keys ?? []).map(String));

/** Throw the whole copy away (Settings, or another person signed in). */
export async function copyClear(): Promise<void> {
  await run('readwrite', (s) => s.clear());
  try {
    localStorage.removeItem(BOOT_KEY);
  } catch {
    /* no storage: nothing to clear */
  }
}

/** The small part that must be there before the first paint (who is signed in, the tags, the
 *  linked calendars) is in localStorage: it can be read at once. */
export const BOOT_KEY = 'bento.boot';

/** What this device changed, and when the server had it. An answer of the server that was asked
 *  for before a change was saved does not know the change yet: for that thing, this device is
 *  right. (A save that failed stays "running": what is on screen is what will be saved.) */
export class Changes {
  /** begun: the saves asked for; saved: the last of them that is known to be saved. A save sends
   *  the whole thing, so a later save that worked also covers an earlier one that failed (until
   *  1.76 a failed save kept the thing "running" for good, and the server's answer never counted
   *  for it again). */
  private ids = new Map<string, { begun: number; saved: number; doneAt: number }>();

  /** A change of this thing is being saved; call the function that comes back when it is. */
  begin(id: string): (saved: boolean) => void {
    const c = this.ids.get(id) ?? { begun: 0, saved: 0, doneAt: 0 };
    const n = ++c.begun;
    this.ids.set(id, c);
    return (saved) => {
      if (!saved) return;
      c.saved = Math.max(c.saved, n);
      c.doneAt = performance.now();
    };
  }

  /** An answer that was asked for at `asked` (performance.now()) may not know this thing as it is here. */
  newer(id: string, asked: number): boolean {
    const c = this.ids.get(id);
    return !!c && (c.saved < c.begun || c.doneAt >= asked);
  }

  /** The ids for which this device is right. */
  newerIds(asked: number): string[] {
    return [...this.ids.keys()].filter((id) => this.newer(id, asked));
  }
}

/** Do this when the page has nothing else to do. */
export const whenIdle = (job: () => void, within = 1500): void => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(job, { timeout: within });
  else window.setTimeout(job, 200);
};
