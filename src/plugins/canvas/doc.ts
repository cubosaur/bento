import type { CanvasElement } from './model';
import { arrowEnds } from './geometry';
import { Signal } from './util';

/* One canvas in memory. `CanvasStore`: what is on it, each thing a plain object that is replaced
 * only when it changes, so React skips the rest. `Session`: every change goes through it, in one
 * transaction (`transact`), and it says what changed: to be saved, and as a step of Undo
 * (store.ts does both). Bento has one person, so the last
 * save of a thing wins. */

function cmp(a: CanvasElement, b: CanvasElement): number {
  // Frames always below the other elements.
  const fa = a.type === 'frame' ? 0 : 1;
  const fb = b.type === 'frame' ? 0 : 1;
  if (fa !== fb) return fa - fb;
  if (a.z !== b.z) return a.z < b.z ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** What a thing is, or that it is gone. */
export type Now = CanvasElement | undefined;

export class CanvasStore {
  private snap = new Map<string, CanvasElement>();
  private sorted: CanvasElement[] | null = null;
  private listeners = new Set<() => void>();
  version = 0;

  /** Things as they are now, or gone. */
  apply(changes: ReadonlyMap<string, Now>): void {
    if (!changes.size) return;
    for (const [id, el] of changes) {
      if (el) this.snap.set(id, el);
      else this.snap.delete(id);
    }
    this.fitArrows(changes);
    this.sorted = null;
    this.version++;
    for (const l of [...this.listeners]) l();
  }

  /** The box (x, y, w, h) of an arrow is the box of the ends that show: an end on an element
   *  points to its edge, not to the point where the drag started. So the selection box, the
   *  area select and "fit" use the arrow as it shows. Only arrows that changed or that are bound
   *  to an element that changed. */
  private fitArrows(touched: ReadonlyMap<string, Now>): void {
    for (const el of this.snap.values()) {
      if (el.type !== 'arrow') continue;
      if (!touched.has(el.id) && !(el.a.bind && touched.has(el.a.bind)) && !(el.b.bind && touched.has(el.b.bind))) continue;
      const { a, b } = arrowEnds(el, (id) => this.snap.get(id));
      const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
      if (box.x !== el.x || box.y !== el.y || box.w !== el.w || box.h !== el.h) this.snap.set(el.id, { ...el, ...box });
    }
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  get(id: string): CanvasElement | undefined {
    return this.snap.get(id);
  }

  /** All elements, bottom to top. */
  all(): CanvasElement[] {
    return (this.sorted ??= [...this.snap.values()].sort(cmp));
  }

  getVersion = (): number => this.version;
}

export interface Change {
  was: Now;
  now: Now;
}
export type Changed = Map<string, Change>;

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** A thing after Undo or Redo: only what that step changed goes from `from` to `to`, so what
 *  another device changed on it since stays. A thing that is gone since stays gone. */
export function stepped(cur: Now, from: Now, to: Now): Now {
  if (!from || !to) return to;
  if (!cur) return undefined;
  const [a, b] = [from, to] as unknown as Record<string, unknown>[];
  const out: Record<string, unknown> = { ...cur };
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) out[k] = b[k];
  return clean(out as unknown as CanvasElement);
}

export const sameThing = (a: Now, b: Now): boolean => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

export interface SessionHooks {
  /** Things changed here: save them. */
  changed: (now: ReadonlyMap<string, Now>) => void;
  /** A step of Undo. `alone`: never one with what comes next (a text that was typed). */
  remember: (label: string, changes: Changed, alone: boolean) => void;
}

export class Session {
  readonly store = new CanvasStore();
  /** What the server has of it was read. */
  readonly ready = new Signal(false);
  /** The editor keeps a text that is being typed (before the canvas locks). */
  finish: (() => void) | null = null;
  /** The editor runs what Undo and Redo put back through this, so it shows as a move. */
  animate: ((change: () => void) => void) | null = null;
  /** The changes of the transaction that runs. They show together at its end; until then
   *  `store.get` gives what was before. */
  private pending = new Map<string, Now>();
  private depth = 0;
  private quiet = false;
  /** What a drag or a text being typed changed so far, each thing as it was before. */
  private gesture: { was: Map<string, Now>; alone: boolean } | null = null;

  constructor(
    readonly id: string,
    private readonly hooks: SessionHooks,
  ) {}

  /** Changes that are one step of Undo together (in a gesture: with the rest of it). */
  transact(fn: () => void): void {
    this.run(fn, false);
  }

  /** Changes that are no step of Undo (sizes measured again). */
  transactQuiet(fn: () => void): void {
    this.run(fn, true);
  }

  private run(fn: () => void, quiet: boolean): void {
    if (this.depth === 0) this.quiet = quiet;
    this.depth++;
    try {
      fn();
    } finally {
      this.depth--;
      if (this.depth === 0) this.commit();
    }
  }

  private commit(): void {
    const changes: Changed = new Map();
    for (const [id, now] of this.pending) {
      const was = this.store.get(id);
      if (was !== now) changes.set(id, { was, now });
    }
    this.pending = new Map();
    if (!changes.size) return;
    const now = new Map([...changes].map(([id, c]) => [id, c.now]));
    this.store.apply(now);
    this.hooks.changed(now);
    if (this.quiet) return;
    if (!this.gesture) this.hooks.remember(labelOf(changes), changes, false);
    else for (const [id, c] of changes) if (!this.gesture.was.has(id)) this.gesture.was.set(id, c.was);
  }

  // ---------- inside a transaction ----------

  private latest(id: string): Now {
    return this.pending.has(id) ? this.pending.get(id) : this.store.get(id);
  }

  set(el: CanvasElement): void {
    this.pending.set(el.id, clean(el));
  }

  /** New props of a thing (undefined takes the prop away). */
  patch(id: string, props: Partial<CanvasElement>): void {
    const el = this.latest(id);
    if (!el) return;
    const cur = el as unknown as Record<string, unknown>;
    if (Object.entries(props).every(([k, v]) => cur[k] === v)) return;
    this.pending.set(id, clean({ ...el, ...props } as CanvasElement));
  }

  delete(id: string): void {
    if (this.latest(id)) this.pending.set(id, undefined);
  }

  // ---------- gestures ----------

  /** Until endGesture() all changes are one step of Undo. `alone`: a text that is typed. */
  beginGesture(alone = false): void {
    if (this.gesture) this.endGesture();
    this.gesture = { was: new Map(), alone };
  }

  endGesture(): void {
    const g = this.gesture;
    this.gesture = null;
    if (!g) return;
    const changes: Changed = new Map();
    for (const [id, was] of g.was) {
      const now = this.store.get(id);
      if (!sameThing(was, now)) changes.set(id, { was, now });
    }
    if (changes.size) this.hooks.remember(labelOf(changes), changes, g.alone);
  }

  /** The gesture was not meant (a second finger came: a pinch): all as it was before it. */
  cancelGesture(): void {
    const g = this.gesture;
    this.gesture = null;
    if (g?.was.size) this.put(g.was);
  }

  /** A change that is no part of the drag or the text that goes on now (a picture that is ready
   *  only then): a step of its own. */
  aside(fn: () => void): void {
    const g = this.gesture;
    this.gesture = null;
    this.beginGesture(!!g);
    try {
      fn();
    } finally {
      this.endGesture();
      this.gesture = g;
    }
  }

  get inGesture(): boolean {
    return !!this.gesture;
  }

  /** A drag or a text being typed changed this thing. */
  holds(id: string): boolean {
    return !!this.gesture?.was.has(id);
  }

  /** Things as they were or became (Undo, Redo), kept and saved. */
  put(to: ReadonlyMap<string, Now>): void {
    this.store.apply(to);
    this.hooks.changed(to);
  }
}

/** Without the props that are not set (they are not saved either). */
function clean(el: CanvasElement): CanvasElement {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(el)) if (v !== undefined) out[k] = v;
  return out as unknown as CanvasElement;
}

const NAMES: Record<CanvasElement['type'], string> = {
  image: 'picture',
  text: 'text',
  sticky: 'note',
  shape: 'shape',
  pen: 'line',
  arrow: 'arrow',
  frame: 'frame',
  link: 'link',
};

/** What a step did, in a word or two ("Undo move"). */
function labelOf(changes: Changed): string {
  const list = [...changes.values()];
  const came = list.filter((c) => !c.was);
  const went = list.filter((c) => !c.now);
  if (came.length && !went.length) {
    const kinds = new Set(came.map((c) => c.now!.type));
    return kinds.size === 1 ? `new ${NAMES[came[0].now!.type]}${came.length > 1 ? 's' : ''}` : `add ${came.length}`;
  }
  if (went.length && !came.length) return went.length > 1 ? `delete ${went.length}` : 'delete';
  const keys = new Set<string>();
  for (const { was, now } of list) {
    // (A frame that grew around what moved in it says nothing.)
    if (!was || !now || (now.type === 'frame' && list.length > 1)) continue;
    const a = was as unknown as Record<string, unknown>;
    const b = now as unknown as Record<string, unknown>;
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) keys.add(k);
  }
  const has = (...ks: string[]) => ks.some((k) => keys.has(k));
  if (has('text', 'name', 'title')) return 'text';
  if (has('crop')) return 'crop';
  if (has('color')) return 'colour';
  if (has('font', 'bold', 'align', 'size') && !has('x', 'y')) return 'text style';
  if (has('r')) return 'turn';
  if (has('w', 'h', 'size')) return 'resize';
  if (has('x', 'y', 'a', 'b')) return 'move';
  if (has('z')) return 'order';
  if (has('group')) return 'group';
  if (has('locked')) return 'lock';
  return 'change';
}
