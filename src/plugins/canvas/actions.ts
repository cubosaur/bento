// The edits of a canvas. All go through session.transact(): one step of Undo each.

import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import type { ArrowElement, ArrowEnd, CanvasElement, FrameElement, ImageElement, PenElement, TextElement } from './model';
import { randomId } from './util';
import { settle } from './frames';
import { arrowEnds, bounds, localToWorld, normDeg, rotateAround, union, type Point, type Rect } from './geometry';
import type { Session } from './doc';

export function newId(): string {
  return randomId(9);
}

/** z keys for n new elements on top of all others. */
export function topKeys(session: Session, n: number): string[] {
  let max: string | null = null;
  for (const el of session.store.all()) if (el.type !== 'frame' && (max === null || el.z > max)) max = el.z;
  return generateNKeysBetween(max, null, n);
}

export function addElements(session: Session, els: CanvasElement[]): void {
  session.transact(() => {
    for (const el of els) session.set(el);
  });
}

/** Change props of elements. patches: id -> props. quiet: no undo step. */
export function patchElements(session: Session, patches: Map<string, Partial<CanvasElement>>, quiet = false): void {
  const run = (fn: () => void) => (quiet ? session.transactQuiet(fn) : session.transact(fn));
  run(() => {
    for (const [id, p] of patches) session.patch(id, p);
  });
}

export function patchOne(session: Session, id: string, p: Partial<CanvasElement>): void {
  patchElements(session, new Map([[id, p]]));
}

export function deleteElements(session: Session, ids: Iterable<string>): void {
  const set = new Set(ids);
  // Frames of deleted elements get smaller again (frames.ts), in the same step.
  const frames = new Set<string>();
  for (const id of set) {
    const f = session.store.get(id)?.frame;
    if (f && !set.has(f)) frames.add(f);
  }
  const fit = frames.size ? settle(session.store.all(), [], { refit: frames, gone: set }) : new Map<string, Partial<CanvasElement>>();
  // Arrows bound to a deleted element keep the end where it shows now.
  const freed: { id: string; key: 'a' | 'b'; p: Point }[] = [];
  for (const el of session.store.all()) {
    if (el.type !== 'arrow' || set.has(el.id)) continue;
    const ends = arrowEnds(el, (id) => session.store.get(id));
    if (el.a.bind && set.has(el.a.bind)) freed.push({ id: el.id, key: 'a', p: ends.a });
    if (el.b.bind && set.has(el.b.bind)) freed.push({ id: el.id, key: 'b', p: ends.b });
  }
  session.transact(() => {
    for (const id of set) session.delete(id);
    for (const f of freed) session.patch(f.id, { [f.key]: { x: f.p.x, y: f.p.y } } as Partial<ArrowElement>);
    patchElements(session, fit);
  });
}

/** Expand a set of ids with all members of their groups. */
export function withGroups(session: Session, ids: Iterable<string>): Set<string> {
  const out = new Set(ids);
  const groups = new Set<string>();
  for (const id of out) {
    const g = session.store.get(id)?.group;
    if (g) groups.add(g);
  }
  if (groups.size) for (const el of session.store.all()) if (el.group && groups.has(el.group)) out.add(el.id);
  return out;
}

export function selectionBounds(session: Session, ids: Iterable<string>): Rect | null {
  const rects: Rect[] = [];
  for (const id of ids) {
    const el = session.store.get(id);
    if (el) rects.push(bounds(el));
  }
  return union(rects);
}

// ---------------------------------------------------------------- order

export function bringToFront(session: Session, ids: Set<string>): void {
  const els = session.store.all().filter((e) => ids.has(e.id) && e.type !== 'frame');
  const keys = topKeys(session, els.length);
  patchElements(session, new Map(els.map((e, i) => [e.id, { z: keys[i] }])));
}

export function sendToBack(session: Session, ids: Set<string>): void {
  const els = session.store.all().filter((e) => ids.has(e.id) && e.type !== 'frame');
  let min: string | null = null;
  for (const e of session.store.all()) if (e.type !== 'frame' && !ids.has(e.id) && (min === null || e.z < min)) min = e.z;
  const keys = generateNKeysBetween(null, min, els.length);
  patchElements(session, new Map(els.map((e, i) => [e.id, { z: keys[i] }])));
}

// ---------------------------------------------------------------- copy

/** Copies of elements, moved by (dx, dy), with new ids and groups, on top. */
export function cloneElements(session: Session, els: CanvasElement[], dx: number, dy: number): CanvasElement[] {
  const idMap = new Map<string, string>();
  const groupMap = new Map<string, string>();
  for (const el of els) idMap.set(el.id, newId());
  const ordered = [...els].sort((a, b) => (a.z < b.z ? -1 : a.z > b.z ? 1 : 0));
  const keys = topKeys(session, ordered.length);
  return ordered.map((el, i) => {
    const c = structuredClone(el) as CanvasElement;
    c.id = idMap.get(el.id)!;
    c.x += dx;
    c.y += dy;
    c.z = el.type === 'frame' ? generateKeyBetween(null, null) : keys[i]!;
    if (c.type === 'frame' && c.base) c.base = { ...c.base, x: c.base.x + dx, y: c.base.y + dy };
    // In the copy of its frame, or in no frame (the editor then puts it in the frame under it).
    const inFrame = c.frame && idMap.get(c.frame);
    if (inFrame) c.frame = inFrame;
    else delete c.frame;
    if (el.group) {
      if (!groupMap.has(el.group)) groupMap.set(el.group, newId());
      c.group = groupMap.get(el.group);
    }
    if (c.type === 'arrow') {
      // An end bound to an element that is not copied stays where it shows now.
      const a = c as ArrowElement;
      const ends = arrowEnds(el as ArrowElement, (id) => session.store.get(id));
      const copyEnd = (end: ArrowEnd, p: Point): ArrowEnd => {
        const bind = end.bind && idMap.get(end.bind);
        return bind ? { ...end, x: p.x + dx, y: p.y + dy, bind } : { x: p.x + dx, y: p.y + dy };
      };
      a.a = copyEnd(a.a, ends.a);
      a.b = copyEnd(a.b, ends.b);
    }
    delete c.locked;
    return c;
  });
}

// ---------------------------------------------------------------- move and resize

/** New props of an element moved by (dx, dy). */
export function movedProps(el: CanvasElement, dx: number, dy: number): Partial<CanvasElement> {
  if (el.type === 'frame' && el.base) return { x: el.x + dx, y: el.y + dy, base: { ...el.base, x: el.base.x + dx, y: el.base.y + dy } } as Partial<FrameElement>;
  if (el.type === 'arrow') {
    return {
      x: el.x + dx,
      y: el.y + dy,
      a: el.a.bind ? el.a : { x: el.a.x + dx, y: el.a.y + dy },
      b: el.b.bind ? el.b : { x: el.b.x + dx, y: el.b.y + dy },
    } as Partial<ArrowElement>;
  }
  return { x: el.x + dx, y: el.y + dy };
}

/** New props of an element scaled from the anchor point (ax, ay). A rotated element only
 *  scales the same in x and y (sx = sy): its centre moves, and it keeps its angle. */
export function scaledProps(el: CanvasElement, ax: number, ay: number, sx: number, sy: number): Partial<CanvasElement> {
  const w = Math.max(2, el.w * sx);
  const h = Math.max(2, el.h * sy);
  let x = ax + (el.x - ax) * sx;
  let y = ay + (el.y - ay) * sy;
  if (el.r) {
    x = ax + (el.x + el.w / 2 - ax) * sx - w / 2;
    y = ay + (el.y + el.h / 2 - ay) * sy - h / 2;
  }
  switch (el.type) {
    case 'text': {
      const t = el as TextElement;
      return { x, y, w, h, size: Math.max(4, Math.round(t.size * Math.min(sx, sy) * 10) / 10) } as Partial<TextElement>;
    }
    case 'arrow':
      return {
        x,
        y,
        w,
        h,
        a: el.a.bind ? el.a : { x: ax + (el.a.x - ax) * sx, y: ay + (el.a.y - ay) * sy },
        b: el.b.bind ? el.b : { x: ax + (el.b.x - ax) * sx, y: ay + (el.b.y - ay) * sy },
      } as Partial<ArrowElement>;
    case 'pen': {
      const p = el as PenElement;
      return { x, y, w, h, points: p.points.map((v, i) => (i % 2 === 0 ? v * sx : v * sy)) } as Partial<PenElement>;
    }
    case 'frame':
      // The new box is the box that the person gave it (frames.ts rebase after the resize).
      return { x, y, w, h, base: undefined } as Partial<FrameElement>;
    default:
      return { x, y, w, h };
  }
}

// ---------------------------------------------------------------- rotate

/** New props of an element turned by `deg` degrees around the point c. */
export function rotatedProps(el: CanvasElement, c: Point, deg: number): Partial<CanvasElement> {
  const a = (deg * Math.PI) / 180;
  if (el.type === 'arrow') {
    // An arrow turns its free ends. A bound end stays on its element.
    const ta = el.a.bind ? el.a : { ...rotateAround(el.a, c, a) };
    const tb = el.b.bind ? el.b : { ...rotateAround(el.b, c, a) };
    return { a: ta, b: tb, x: Math.min(ta.x, tb.x), y: Math.min(ta.y, tb.y), w: Math.abs(ta.x - tb.x), h: Math.abs(ta.y - tb.y) } as Partial<ArrowElement>;
  }
  const m = rotateAround({ x: el.x + el.w / 2, y: el.y + el.h / 2 }, c, a);
  const r = normDeg((el.r ?? 0) + deg);
  return { x: m.x - el.w / 2, y: m.y - el.h / 2, r: Math.abs(r) < 1e-6 ? undefined : r };
}

/** New box of an element with a new size (measured text): the top-left corner stays at
 *  its place on the screen, also when the element is rotated. */
export function resizedKeepCorner(el: CanvasElement, w: number, h: number): { x: number; y: number; w: number; h: number } {
  if (!el.r) return { x: el.x, y: el.y, w, h };
  const tl = localToWorld(el, 0, 0);
  const a = (el.r * Math.PI) / 180;
  // The new centre: from the corner, half the new size along the rotated axes.
  const cx = tl.x + (w / 2) * Math.cos(a) - (h / 2) * Math.sin(a);
  const cy = tl.y + (w / 2) * Math.sin(a) + (h / 2) * Math.cos(a);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

// ---------------------------------------------------------------- images

export function imageElement(asset: string, nw: number, nh: number, x: number, y: number, z: string): ImageElement {
  return { id: newId(), type: 'image', asset, nw, nh, x, y, w: nw, h: nh, z };
}
