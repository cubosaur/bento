import { ApiError, call } from './api';
import { TOUCH_DEVICE } from './app';
import { saveAll } from './desktop';
import { proveByWindows } from './hosting';
import { Signal, toast } from './signal';

/* A lock by a PIN of four numbers for the data of one plugin, as the journal has it, but
 * on its own: either plugin may be off.
 *
 * The lock is the server's (worker/index.ts: PinLock). While a PIN is set, the data comes and is
 * saved only with the key that the right PIN gets; the page keeps that key here in memory only,
 * and the plugin keeps what it read in memory only too, so a locked plugin has nothing of its
 * data on the page: locking drops the key and tells the plugin to drop the rest (`closed`).
 * Each plugin makes a lock of its own with `createPinLock`: its routes, its header, its choices
 * of when to lock by itself. What draws it: components/PinLock.tsx.
 *
 * The journal has its own copy of this from before (src/plugins/journal: store.ts, Pin.tsx), with
 * the fingerprint of the phone; it can move onto this one. */

export interface LockState {
  /** The server said how it is. */
  known: boolean;
  /** A PIN is set. */
  pin: boolean;
  /** The data can be read here now (no PIN, or the right one was given). */
  open: boolean;
  /** No PIN is taken before this time (ms): five wrong ones. 0: none. */
  until: number;
}

/** What a try with a PIN gave. `left` < 0: not a wrong PIN, `text` says what went wrong. */
export type PinAnswer = { ok: true } | { ok: false; left: number; wait: number; text?: string };

/** The dialog of the PIN that shows. */
export type PinFlow =
  /** A new PIN, typed twice. `reset`: after Forgot PIN and a new sign-in. */
  | { kind: 'set'; reset?: boolean }
  /** The PIN there is, then a new one twice. */
  | { kind: 'change' }
  /** The PIN there is: the lock goes. */
  | { kind: 'off' }
  /** "Sign in to Bento again to set a new PIN." */
  | { kind: 'forgot' }
  /** Something that needs the PIN first (Delete all): `run` gets it. */
  | { kind: 'ask'; title: string; run: (pin: string) => Promise<PinAnswer> };

/** Minutes after the page was last on the screen; 0: as soon as it is left. */
export type LockAfter = 0 | 1 | 5 | 15;

export interface PinLockOptions {
  /** The name of what is locked, for what the lock says ("Health is locked"). */
  name: string;
  /** Its routes at the Worker: `${api}/state`, /unlock, /lock, /pin, /reset. */
  api: string;
  /** The header that carries the key of the open door. */
  header: string;
  /** Where this device notes that Forgot PIN was asked (localStorage). */
  resetKey: string;
  /** When it locks by itself, as this device has it (the settings of the plugin). */
  after: () => LockAfter;
  /** A PC: also when the window is minimized or the PC slept. */
  hidden: () => boolean;
  /** It opened: the plugin reads its data. */
  opened?: () => void;
  /** It locked here: nothing of the data stays on the page. */
  closed: () => void;
  /** Before it locks: save now what waits, and give the saves that are on their way (the door
   *  closes at the server once they are done). */
  flush?: () => Promise<unknown>[];
}

export type PinLock = ReturnType<typeof createPinLock>;

const send = (body: unknown, method = 'POST'): RequestInit => ({ method, body: JSON.stringify(body) });

export function createPinLock(opts: PinLockOptions) {
  const state = new Signal<LockState>({ known: false, pin: false, open: false, until: 0 });
  const flow = new Signal<PinFlow | null>(null);
  /** The key of the open door: in memory only. */
  let key: string | null = null;

  const withKey = (k: string | null, init: RequestInit): RequestInit => (k ? { ...init, headers: { ...init.headers, [opts.header]: k } } : init);

  /** An opaque handle to the door open right now: a save queued just before locking still uses
   *  this door while `lockNow` waits for it, and a read checks `same()` so an answer that arrives
   *  after locking never puts data back into memory. */
  function door() {
    const k = key;
    return {
      same: () => state.value.open && k === key,
      ask: async <T>(path: string, init: RequestInit = { method: 'GET' }): Promise<T> => {
        try {
          return await call<T>(`${opts.api}${path}`, withKey(k, init));
        } catch (err) {
          if (err instanceof ApiError && err.status === 423) {
            if (key && key !== k) return call<T>(`${opts.api}${path}`, withKey(key, init));
            if (k === key) closed();
          }
          throw err;
        }
      },
    };
  }

  /** Ask the server with the key (`path` under the routes of the plugin). It says the lock is
   *  closed (the door ended there): closed here too. */
  async function ask<T>(path: string, init: RequestInit = { method: 'GET' }): Promise<T> {
    const k = key;
    try {
      return await call<T>(`${opts.api}${path}`, withKey(k, init));
    } catch (err) {
      if (err instanceof ApiError && err.status === 423 && k === key) closed();
      throw err;
    }
  }

  /** What the server said to a try with a PIN, as a PinAnswer. */
  function pinAnswer(err: unknown): PinAnswer {
    if (err instanceof ApiError && (err.status === 401 || err.status === 429)) {
      const body = (err.body ?? {}) as { left?: number; wait?: number };
      const wait = Number(body.wait) || 0;
      if (wait) state.set({ ...state.value, until: Date.now() + wait * 1000 });
      return { ok: false, left: Number(body.left) || 0, wait };
    }
    return { ok: false, left: -1, wait: 0, text: err instanceof ApiError && err.status ? err.message : 'Bento cannot be reached.' };
  }

  function opened(k: string | null): void {
    key = k;
    seenAt = Date.now();
    state.set({ ...state.value, known: true, open: true, until: 0 });
    opts.opened?.();
  }

  /** Locked here: the key is gone, and the plugin drops its data. */
  function closed(): void {
    key = null;
    if (state.value.open) state.set({ ...state.value, open: false });
    opts.closed();
  }

  /** How the lock is at the server (and what else the plugin keeps there: the answer has it). */
  async function readState<T extends object>(query = ''): Promise<T & { pin: boolean; open: boolean; wait: number }> {
    const k = key;
    const s = await call<T & { pin: boolean; open: boolean; wait: number }>(`${opts.api}/state${query}`, withKey(k, { method: 'GET' }));
    if (k !== key) return s;
    const was = state.value.open;
    if (!s.open && key) closed();
    state.set({ known: true, pin: s.pin, open: s.open, until: s.wait ? Date.now() + s.wait * 1000 : 0 });
    // Without a PIN it is open from the first answer on.
    if (s.open && !was) opts.opened?.();
    return s;
  }

  async function unlock(pin: string): Promise<PinAnswer> {
    try {
      opened((await call<{ key: string | null }>(`${opts.api}/unlock`, send({ pin }))).key);
      return { ok: true };
    } catch (err) {
      return pinAnswer(err);
    }
  }

  /** Verify the PIN without opening a session (step 0 of Change PIN keeps a locked plugin locked). */
  async function checkPin(pin: string): Promise<PinAnswer> {
    try {
      await call<{ key: string | null }>(`${opts.api}/unlock`, send({ pin, check: true }));
      return { ok: true };
    } catch (err) {
      return pinAnswer(err);
    }
  }

  /** Lock now: what waits is saved first, then the key and the data leave the page. */
  function lockNow(): void {
    if (!state.value.pin || !state.value.open) return;
    const waits = opts.flush?.() ?? [];
    const k = key;
    closed();
    // The door closes at the server too, once nothing waits to be saved through it.
    if (k) void Promise.allSettled(waits).then(() => call(`${opts.api}/lock`, withKey(k, send({}))).catch(() => undefined));
  }

  /** Set a PIN (pin: null takes the lock away). With a PIN there is one: `current`, or `reset`
   *  after Forgot PIN and a new sign-in. */
  async function setPin(pin: string | null, how: { current?: string; reset?: boolean } = {}): Promise<PinAnswer> {
    try {
      const out = await call<{ pin: boolean; key: string | null }>(`${opts.api}/pin`, send({ pin, ...how }, 'PUT'));
      state.set({ ...state.value, known: true, pin: out.pin });
      opened(out.key);
      localStorage.removeItem(opts.resetKey);
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) return { ok: false, left: -1, wait: 0, text: 'Sign in to Bento again first: Forgot PIN.' };
      return pinAnswer(err);
    }
  }

  // ---------- Forgot PIN ----------

  const RESET_MS = 15 * 60_000;

  /** Forgot PIN: the server notes the time, and the person signs in to Bento again (the page goes
   *  to the sign-out of Cloudflare Access, which comes back here: 'away'). After that sign-in a
   *  new PIN can be set (`resetAsked`). Local development has no sign-in: 'here', the new PIN at once. */
  async function forgotPin(): Promise<'here' | 'away'> {
    const out = await call<{ signOut: boolean; windows?: true }>(`${opts.api}/reset`, send({}));
    // (A Bento on this PC: Windows asks the person.)
    if (out.windows) await proveByWindows();
    localStorage.setItem(opts.resetKey, String(Date.now()));
    if (!out.signOut) return 'here';
    await saveAll();
    location.href = `/cdn-cgi/access/logout?returnTo=${encodeURIComponent(`${location.origin}/`)}`;
    return 'away';
  }

  /** Forgot PIN was asked a moment ago on this device: the new PIN is to be set. */
  function resetAsked(): boolean {
    const at = Number(localStorage.getItem(opts.resetKey));
    return at > 0 && Date.now() - at < RESET_MS;
  }

  /** Something that needs the PIN first, when one is set: the dialog asks for it and runs it. */
  function withPin(title: string, run: (pin?: string) => Promise<PinAnswer>, said?: string): void {
    const tell = (out: PinAnswer) => {
      if (out.ok) said && toast(said);
      else if (out.left < 0 && out.text && !state.value.pin) toast(out.text, true);
      return out;
    };
    if (state.value.pin) flow.set({ kind: 'ask', title, run: (pin) => run(pin).then(tell) });
    else void run().then(tell);
  }

  // ---------- locking by itself ----------

  /** The page of the plugin shows, and when it last did. */
  let onScreen = false;
  let seenAt = 0;
  let lastTick = Date.now();

  /** The page of the plugin comes or goes (another tab was opened). */
  function shows(on: boolean): void {
    onScreen = on;
    seenAt = Date.now();
    if (!on && opts.after() === 0) lockNow();
  }

  /** Every few seconds, and when the window comes back: is it time to lock? */
  function tick(): void {
    const now = Date.now();
    // The clock jumped: the PC or the phone slept.
    const slept = now - lastTick > 90_000;
    lastTick = now;
    if (!state.value.pin || !state.value.open) return;
    if (slept && (TOUCH_DEVICE || opts.hidden())) return lockNow();
    if (onScreen && document.visibilityState === 'visible') {
      seenAt = now;
      return;
    }
    if (opts.after() === 0 ? !onScreen : now - seenAt > opts.after() * 60_000) lockNow();
  }

  /** Bento leaves the screen: a phone always locks; a PC when the plugin locks as soon as it is
   *  left, or when "Lock when Bento is minimized" is on. */
  const leaves = () => TOUCH_DEVICE || opts.hidden() || opts.after() === 0;
  function away(): void {
    if (document.visibilityState === 'hidden' && leaves()) lockNow();
    else tick();
  }

  /** While the plugin is on (its `start`). Gives the function that stops it. */
  function watch(): () => void {
    const timer = window.setInterval(tick, 5000);
    const tray = () => leaves() && lockNow();
    document.addEventListener('visibilitychange', away);
    // The Android app goes to the background; the window of the Windows app goes into the tray.
    window.addEventListener('bento-leave', tray);
    window.addEventListener('hq-flush', tray);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('bento-leave', tray);
      window.removeEventListener('hq-flush', tray);
      // The plugin was turned off: nothing of its data stays on the page.
      if (state.value.pin) lockNow();
      flow.set(null);
    };
  }

  return { name: opts.name, state, flow, ask, door, send, pinAnswer, readState, unlock, checkPin, lockNow, setPin, forgotPin, resetAsked, withPin, shows, watch };
}
