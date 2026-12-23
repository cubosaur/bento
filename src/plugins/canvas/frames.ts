// Frames that hold their elements. An element is in a frame when its `frame`
// prop has the id of the frame: it moves with the frame, and the frame grows around it. When
// elements go out of the frame (deleted, dragged away), it gets smaller again, but never smaller
// than its base: the box that the person gave it. While a person drags elements a little out
// of their frame, the frame holds on to them; dragged far or fast, it lets them go (editor.ts).
// The frame moves to its new box on a spring (elements.tsx).
//
// Pure functions on a list of elements: they return patches (id -> props), the editor writes
// them in the same undo step as the change that caused them.

import type { CanvasElement, FrameElement } from './model';
import { bounds, center, union, type Point, type Rect } from './geometry';

export type Patches = Map<string, Partial<CanvasElement>>;

/** A dragged element lets go of its frame when it goes out by more than this part of the
 *  frame (its width or height). */
export const LET_GO = 0.3;
/** ... and never later than this many px on the screen, never earlier than LET_GO_MIN_PX. */
const LET_GO_MAX_PX = 360;
const LET_GO_MIN_PX = 48;
/** A fast drag out of the frame lets go at once: pointer speed (px on the screen per ms) ... */
export const FLING_SPEED = 2.2;
/** ... when the elements are this many px (screen) out of the frame. */
const FLING_OUT_PX = 12;

/** The box that the person gave the frame. */
export function baseOf(f: FrameElement): Rect {
  return f.base ? { ...f.base } : { x: f.x, y: f.y, w: f.w, h: f.h };
}

/** Space between the elements and the edge of a frame that grew around them (world px). */
export function framePad(base: Rect): number {
  return Math.min(80, Math.max(8, Math.max(base.w, base.h) * 0.03));
}

function grow(r: Rect, d: number): Rect {
  return { x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d };
}

function sameRect(a: Rect, b: Rect): boolean {
  const e = 1e-6 * Math.max(1, Math.abs(a.w), Math.abs(a.h));
  return Math.abs(a.x - b.x) < e && Math.abs(a.y - b.y) < e && Math.abs(a.w - b.w) < e && Math.abs(a.h - b.h) < e;
}

function inRect(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/** The box of a frame: its base and the boxes of its elements, with a margin. */
export function fitBox(base: Rect, boxes: Rect[]): Rect {
  const pad = framePad(base);
  return union([base, ...boxes.map((b) => grow(b, pad))])!;
}

/** Props of a frame that shows `box` (base: only set when it is not the same box). */
export function boxProps(base: Rect, box: Rect): Partial<FrameElement> {
  return { x: box.x, y: box.y, w: box.w, h: box.h, base: sameRect(box, base) ? undefined : { x: base.x, y: base.y, w: base.w, h: base.h } };
}

/** The elements with the patches on them, without the ones in `gone` (plain objects). */
export function applied(all: CanvasElement[], patches: Patches, gone?: ReadonlySet<string>): CanvasElement[] {
  const out: CanvasElement[] = [];
  for (const e of all) {
    if (gone?.has(e.id)) continue;
    const p = patches.get(e.id);
    out.push(p ? ({ ...e, ...p } as CanvasElement) : e);
  }
  return out;
}

function framesById(all: CanvasElement[]): Map<string, FrameElement> {
  const m = new Map<string, FrameElement>();
  for (const e of all) if (e.type === 'frame') m.set(e.id, e);
  return m;
}

/** The frame that holds an element (none: in no frame, or its frame is gone). */
export function frameOf(el: CanvasElement, frames: Map<string, FrameElement>): FrameElement | undefined {
  return el.type !== 'frame' && el.frame ? frames.get(el.frame) : undefined;
}

/** The elements in a frame. */
export function membersOf(all: CanvasElement[], frameId: string): CanvasElement[] {
  return all.filter((e) => e.type !== 'frame' && e.frame === frameId);
}

/** The top frame whose box has the point (not the frames in `not`). `all`: bottom to top. */
export function frameAt(all: CanvasElement[], p: Point, not?: ReadonlySet<string>): FrameElement | undefined {
  for (let i = all.length - 1; i >= 0; i--) {
    const f = all[i]!;
    if (f.type === 'frame' && !not?.has(f.id) && inRect(p, f)) return f;
  }
  return undefined;
}

/** Patches that fit frames around the elements in them again. */
export function fitFrames(all: CanvasElement[], frameIds: Iterable<string>): Patches {
  const want = new Set(frameIds);
  const out: Patches = new Map();
  if (!want.size) return out;
  const boxes = new Map<string, Rect[]>();
  for (const el of all) {
    if (el.type === 'frame' || !el.frame || !want.has(el.frame)) continue;
    const list = boxes.get(el.frame) ?? [];
    list.push(bounds(el));
    boxes.set(el.frame, list);
  }
  for (const f of all) {
    if (f.type !== 'frame' || !want.has(f.id)) continue;
    const base = baseOf(f);
    const box = fitBox(base, boxes.get(f.id) ?? []);
    const p = boxProps(base, box);
    const sameBase = p.base ? !!f.base && sameRect(p.base, f.base) : !f.base;
    if (!sameRect(box, f) || !sameBase) out.set(f.id, p);
  }
  return out;
}

/** After a change of the elements `ids` (new, moved, resized): an element in no frame (or in
 *  `leave`: it let go of its frame in a drag) goes into the frame under its centre, and the
 *  frames of all of them fit their elements again. `refit`: more frames to fit (for example
 *  the frames of deleted elements, with `gone`). */
export function settle(all: CanvasElement[], ids: Iterable<string>, opts: { leave?: ReadonlySet<string>; refit?: Iterable<string>; gone?: ReadonlySet<string> } = {}): Patches {
  const list = opts.gone?.size ? all.filter((e) => !opts.gone!.has(e.id)) : all;
  const frames = framesById(list);
  const byId = new Map(list.map((e) => [e.id, e]));
  const patches: Patches = new Map();
  const touched = new Set(opts.refit ?? []);
  for (const id of ids) {
    const el = byId.get(id);
    if (!el || el.type === 'frame') continue;
    const cur = frameOf(el, frames);
    if (cur) touched.add(cur.id);
    if (cur && !opts.leave?.has(id)) continue;
    const to = frameAt(list, center(bounds(el)));
    if (to) touched.add(to.id);
    if (to?.id !== el.frame) patches.set(id, { frame: to?.id });
  }
  for (const [id, p] of fitFrames(applied(list, patches), touched)) patches.set(id, p);
  return patches;
}

/** After the person gave a frame a new box (drawn or resized; base not set): elements in it
 *  whose centre is now outside leave it, and elements in no frame whose centre is inside go
 *  in. Then the frame fits its elements. */
export function rebase(all: CanvasElement[], frameId: string): Patches {
  const frames = framesById(all);
  const f = frames.get(frameId);
  const patches: Patches = new Map();
  if (!f) return patches;
  const base = baseOf(f);
  const touched = new Set([frameId]);
  const not = new Set([frameId]);
  for (const el of all) {
    if (el.type === 'frame' || el.locked) continue;
    const c = center(bounds(el));
    const inside = inRect(c, base);
    if (el.frame === frameId && !inside) {
      const to = frameAt(all, c, not);
      if (to) touched.add(to.id);
      patches.set(el.id, { frame: to?.id });
    } else if (inside && el.frame !== frameId && !frameOf(el, frames)) patches.set(el.id, { frame: frameId });
  }
  for (const [id, p] of fitFrames(applied(all, patches), touched)) patches.set(id, p);
  return patches;
}

// ---------------------------------------------------------------- drag

/** A frame that holds on to elements of it that a person drags (the frame does not move). */
export interface Hold {
  id: string;
  base: Rect;
  /** The box of the frame with only the elements that stay. */
  rest: Rect;
  /** The box of the dragged elements of this frame at the start of the drag. */
  start: Rect;
  ids: string[];
  /** The frame let go of them in this drag. */
  free: boolean;
}

/** The frames that hold on to dragged elements (`dragged`: all elements of the drag, with the
 *  frames that move and their elements). */
export function holdsFor(all: CanvasElement[], dragged: ReadonlySet<string>): Hold[] {
  const frames = framesById(all);
  const byId = new Map(all.map((e) => [e.id, e]));
  const groups = new Map<string, CanvasElement[]>();
  for (const id of dragged) {
    const el = byId.get(id);
    const f = el && frameOf(el, frames);
    if (!f || dragged.has(f.id)) continue;
    const list = groups.get(f.id) ?? [];
    list.push(el);
    groups.set(f.id, list);
  }
  const out: Hold[] = [];
  for (const [fid, els] of groups) {
    const f = frames.get(fid)!;
    const base = baseOf(f);
    const stay = membersOf(all, fid).filter((e) => !dragged.has(e.id));
    out.push({ id: fid, base, rest: fitBox(base, stay.map(bounds)), start: union(els.map(bounds))!, ids: els.map((e) => e.id), free: false });
  }
  return out;
}

/** The dragged elements of a hold moved by (dx, dy): the box of the frame that holds them, and
 *  if the frame lets them go (too far out, or fast out; speed in px per ms on the screen). */
export function pull(h: Hold, dx: number, dy: number, z: number, speed: number): { box: Rect; letGo: boolean } {
  const s = h.start;
  const g = { x: s.x + dx, y: s.y + dy, w: s.w, h: s.h };
  const r = h.rest;
  // How far out on each side, more than at the start (an element that was out a part already).
  const more = (now: number, before: number) => now - Math.max(0, before);
  const outX = Math.max(more(r.x - g.x, r.x - s.x), more(g.x + g.w - r.x - r.w, s.x + s.w - r.x - r.w));
  const outY = Math.max(more(r.y - g.y, r.y - s.y), more(g.y + g.h - r.y - r.h, s.y + s.h - r.y - r.h));
  const limit = (size: number) => Math.min(LET_GO_MAX_PX / z, Math.max(LET_GO_MIN_PX / z, size * LET_GO));
  const far = outX > limit(r.w) || outY > limit(r.h);
  const fast = speed > FLING_SPEED && Math.max(outX, outY) * z > FLING_OUT_PX;
  return { box: union([r, grow(g, framePad(h.base))])!, letGo: far || fast };
}
