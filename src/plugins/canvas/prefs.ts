import { TOUCH_DEVICE } from '../../lib/app';
import type { LockAfter } from '../../lib/pinLock';
import { hasKept, syncedFields } from '../../lib/prefs';
import { Signal } from '../../lib/signal';

/* The choices of Canvas. `CanvasPrefs`: its settings, one for all devices (lib/prefs.ts:
 * "canvas.background" …). `CanvasView`: what is only a view and stays on each device: the canvas
 * that is open, how the page of the canvases is arranged, its filter, the tray put small, and
 * where each canvas was looked at last. */

export type Background = 'plain' | 'dots' | 'grid';
/** When the tray shows on a PC: always, or only while something from another device is in it. */
export type TrayShows = 'always' | 'shared';

export interface CanvasPrefs {
  background: Background;
  /** How strong its dots or lines are, in percent. */
  strength: number;
  tray: TrayShows;
  lock: LockAfter;
  lockHidden: boolean;
}

const KEY = 'bento.canvas';
const START: CanvasPrefs = { background: 'dots', strength: 50, tray: 'always', lock: 0, lockHidden: true };

function tidy(kept: Partial<CanvasPrefs> | null): CanvasPrefs {
  if (!kept || typeof kept !== 'object') return START;
  const strength = Math.round(Number(kept.strength));
  return {
    background: kept.background === 'plain' || kept.background === 'grid' ? kept.background : 'dots',
    strength: strength >= 10 && strength <= 100 ? strength : 50,
    tray: kept.tray === 'shared' ? 'shared' : 'always',
    lock: kept.lock === 1 || kept.lock === 5 || kept.lock === 15 ? kept.lock : 0,
    lockHidden: kept.lockHidden !== false,
  };
}

function read<T>(key: string, start: T, make: (kept: Partial<T> | null) => T): T {
  try {
    return make(JSON.parse(localStorage.getItem(key) || 'null') as Partial<T> | null);
  } catch {
    return start;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* no storage: the choice holds until the page is closed */
  }
}

export const prefs = new Signal<CanvasPrefs>(read(KEY, START, tidy));

function keep(change: Partial<CanvasPrefs>): void {
  prefs.set({ ...prefs.value, ...change });
  write(KEY, prefs.value);
}

const shareFields = syncedFields('canvas', prefs, keep, tidy, () => hasKept(KEY));

export function setPrefs(change: Partial<CanvasPrefs>): void {
  keep(change);
  shareFields(change);
}

// ---------- on this device ----------

export type Arrange = 'group' | 'tag' | 'recent';

export interface CanvasView {
  /** The canvas that is open (null: the page of the canvases). */
  open: string | null;
  arrange: Arrange;
  /** The page shows only canvases with this tag. */
  filter: string | null;
  /** The tray is put small: only its button with the number shows. */
  traySmall: boolean;
}

const VIEW_KEY = 'bento.canvas.view';
const VIEW_START: CanvasView = { open: null, arrange: 'group', filter: null, traySmall: TOUCH_DEVICE };

export const view = new Signal<CanvasView>(
  read(VIEW_KEY, VIEW_START, (k) => ({
    open: typeof k?.open === 'string' ? k.open : null,
    arrange: k?.arrange === 'tag' || k?.arrange === 'recent' ? k.arrange : 'group',
    filter: typeof k?.filter === 'string' ? k.filter : null,
    traySmall: typeof k?.traySmall === 'boolean' ? k.traySmall : TOUCH_DEVICE,
  })),
);

export function setView(change: Partial<CanvasView>): void {
  view.set({ ...view.value, ...change });
  write(VIEW_KEY, view.value);
}

/** Where a canvas was looked at last: the point of the canvas at the top left, and the zoom. */
export type Place = [x: number, y: number, z: number];
const PLACE_KEY = 'bento.canvas.places';
/** The last ones (a canvas that is deleted falls out by itself). */
const PLACES = 60;

const places = (): Record<string, Place> => read<Record<string, Place>>(PLACE_KEY, {}, (k) => (k && typeof k === 'object' ? (k as Record<string, Place>) : {}));

export function placeOf(id: string): Place | null {
  const p = places()[id];
  return Array.isArray(p) && p.length === 3 && p.every((n) => Number.isFinite(n)) && p[2] > 0 ? p : null;
}

export function keepPlace(id: string, place: Place): void {
  const all = places();
  delete all[id];
  all[id] = place;
  write(PLACE_KEY, Object.fromEntries(Object.entries(all).slice(-PLACES)));
}

/** This browser or app, so the tray knows what came from another one. A name made up once. */
export const DEVICE: string = (() => {
  const key = 'bento.canvas.device';
  try {
    const kept = localStorage.getItem(key);
    if (kept && /^[\w-]{8,64}$/.test(kept)) return kept;
    const id = crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
})();
