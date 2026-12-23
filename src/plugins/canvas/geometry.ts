import type { ArrowElement, ArrowEnd, CanvasElement, PenElement, ShapeElement } from './model';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Camera: screen = world * z + (x, y). */
export interface Camera {
  x: number;
  y: number;
  z: number;
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 32;

export function screenToWorld(cam: Camera, sx: number, sy: number): Point {
  return { x: (sx - cam.x) / cam.z, y: (sy - cam.y) / cam.z };
}

export function worldToScreen(cam: Camera, wx: number, wy: number): Point {
  return { x: wx * cam.z + cam.x, y: wy * cam.z + cam.y };
}

export function rectToScreen(cam: Camera, r: Rect): Rect {
  return { x: r.x * cam.z + cam.x, y: r.y * cam.z + cam.y, w: r.w * cam.z, h: r.h * cam.z };
}

export function zoomAt(cam: Camera, sx: number, sy: number, factor: number): Camera {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.z * factor));
  const f = z / cam.z;
  return { z, x: sx - (sx - cam.x) * f, y: sy - (sy - cam.y) * f };
}

/** Camera with zoom z (clamped) that keeps the world point under the screen point (sx, sy) of
 *  `from` at the same place. Smooth zoom uses the camera of this moment, not the target, so
 *  what is under the pointer now stays under it. */
export function zoomKeeping(from: Camera, sx: number, sy: number, z: number): Camera {
  const nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  const w = screenToWorld(from, sx, sy);
  return { z: nz, x: sx - w.x * nz, y: sy - w.y * nz };
}

/** One step (part k, 0 to 1) of a smooth camera move from c to t. Two cameras with different
 *  zoom differ by a scale around one screen point: the step scales around that point, so a
 *  zoom at the pointer keeps the point under the pointer in all steps. */
export function cameraStep(c: Camera, t: Camera, k: number): Camera {
  const lz = Math.log(t.z / c.z);
  if (Math.abs(lz) < 1e-4) return { z: c.z * Math.exp(lz * k), x: c.x + (t.x - c.x) * k, y: c.y + (t.y - c.y) * k };
  const px = (c.x * t.z - t.x * c.z) / (t.z - c.z);
  const py = (c.y * t.z - t.y * c.z) / (t.z - c.z);
  const f = Math.exp(lz * k);
  return { z: c.z * f, x: px - (px - c.x) * f, y: py - (py - c.y) * f };
}

/** The same view to the eye (less than half a pixel). */
export function sameCamera(a: Camera, b: Camera): boolean {
  return Math.abs(a.z / b.z - 1) < 5e-4 && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
}

/** Camera that shows `r` in a view of size vw x vh with a margin. */
export function fitRect(r: Rect, vw: number, vh: number, margin = 48, maxZoom = 1): Camera {
  const z = Math.min(maxZoom, Math.max(MIN_ZOOM, Math.min((vw - margin * 2) / Math.max(r.w, 1), (vh - margin * 2) / Math.max(r.h, 1))));
  return { z, x: vw / 2 - (r.x + r.w / 2) * z, y: vh / 2 - (r.y + r.h / 2) * z };
}

export function viewRect(cam: Camera, vw: number, vh: number): Rect {
  return { x: -cam.x / cam.z, y: -cam.y / cam.z, w: vw / cam.z, h: vh / cam.z };
}

export function union(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w);
    y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function contains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

export function normRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

export function center(r: Rect): Point {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/** Rotation of an element in radians. Arrows and frames do not rotate. */
export function rotationOf(el: CanvasElement): number {
  return el.type === 'arrow' || el.type === 'frame' || !el.r ? 0 : (el.r * Math.PI) / 180;
}

/** Degrees in the range -180 to 180. */
export function normDeg(d: number): number {
  const r = ((((d + 180) % 360) + 360) % 360) - 180;
  return r === -180 ? 180 : r;
}

export function rotate(p: Point, a: number): Point {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Rotate p around c by a (radians). */
export function rotateAround(p: Point, c: Point, a: number): Point {
  const d = rotate({ x: p.x - c.x, y: p.y - c.y }, a);
  return { x: c.x + d.x, y: c.y + d.y };
}

/** Bounds of an element in world coordinates (of the rotated element: the box around it). */
export function bounds(el: CanvasElement): Rect {
  const a = rotationOf(el);
  if (!a) return { x: el.x, y: el.y, w: el.w, h: el.h };
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const w = el.w * c + el.h * s;
  const h = el.w * s + el.h * c;
  return { x: el.x + el.w / 2 - w / 2, y: el.y + el.h / 2 - h / 2, w, h };
}

/** World point of a point on an element: px from its top-left corner before the rotation. */
export function localToWorld(el: CanvasElement, lx: number, ly: number): Point {
  const a = rotationOf(el);
  if (!a) return { x: el.x + lx, y: el.y + ly };
  return rotateAround({ x: el.x + lx, y: el.y + ly }, { x: el.x + el.w / 2, y: el.y + el.h / 2 }, a);
}

export function worldToLocal(el: CanvasElement, p: Point): Point {
  const a = rotationOf(el);
  const q = a ? rotateAround(p, { x: el.x + el.w / 2, y: el.y + el.h / 2 }, -a) : p;
  return { x: q.x - el.x, y: q.y - el.y };
}

// ------------------------------------------------------------------ boxes on the screen

/** A box on the screen: centre, size and rotation (degrees). */
export interface SBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  deg: number;
}

export function boxOfRect(r: Rect): SBox {
  return { cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w, h: r.h, deg: 0 };
}

/** The box of an element on the screen, with its rotation. */
export function boxOfElement(cam: Camera, el: CanvasElement): SBox {
  const c = worldToScreen(cam, el.x + el.w / 2, el.y + el.h / 2);
  const deg = el.type === 'arrow' || el.type === 'frame' ? 0 : (el.r ?? 0);
  return { cx: c.x, cy: c.y, w: el.w * cam.z, h: el.h * cam.z, deg };
}

/** Screen point at (lx, ly) from the centre of the box, in the axes of the box. */
export function pointIn(b: SBox, lx: number, ly: number): Point {
  const d = rotate({ x: lx, y: ly }, (b.deg * Math.PI) / 180);
  return { x: b.cx + d.x, y: b.cy + d.y };
}

export function boxStyle(b: SBox, pad = 0): { left: number; top: number; width: number; height: number; transform?: string } {
  return {
    left: b.cx - b.w / 2 - pad,
    top: b.cy - b.h / 2 - pad,
    width: b.w + pad * 2,
    height: b.h + pad * 2,
    transform: b.deg ? `rotate(${b.deg}deg)` : undefined,
  };
}

/** Where an arrow end points to: the end point, its spot on the bound element, or (older
 *  arrows, no u, v) the edge of the bound element. */
export function arrowEnds(el: ArrowElement, lookup: (id: string) => CanvasElement | undefined): { a: Point; b: Point } {
  const target = (end: ArrowEnd) => (end.bind ? lookup(end.bind) : undefined);
  const spot = (end: ArrowEnd, t: CanvasElement | undefined): Point | null =>
    t && end.u !== undefined && end.v !== undefined ? localToWorld(t, end.u * t.w, end.v * t.h) : null;
  const aTarget = target(el.a);
  const bTarget = target(el.b);
  const aSpot = spot(el.a, aTarget);
  const bSpot = spot(el.b, bTarget);
  // Where an edge end points from: the other end (its spot, or the centre of its element).
  const aRef = aSpot ?? (aTarget ? center(bounds(aTarget)) : { x: el.a.x, y: el.a.y });
  const bRef = bSpot ?? (bTarget ? center(bounds(bTarget)) : { x: el.b.x, y: el.b.y });
  const resolve = (end: ArrowEnd, t: CanvasElement | undefined, s: Point | null, other: Point): Point =>
    s ?? (t ? edgePoint(bounds(t), other) : { x: end.x, y: end.y });
  return { a: resolve(el.a, aTarget, aSpot, bRef), b: resolve(el.b, bTarget, bSpot, aRef) };
}

/** An arrow end on the element at the world point p: it stays on that spot of the element. */
export function anchoredEnd(el: CanvasElement, p: Point): ArrowEnd {
  const l = worldToLocal(el, p);
  return { x: p.x, y: p.y, bind: el.id, u: el.w ? l.x / el.w : 0.5, v: el.h ? l.y / el.h : 0.5 };
}

/** Point on the edge of r (plus a small gap) on the line from the centre of r to p. */
export function edgePoint(r: Rect, p: Point, gap = 6): Point {
  const c = center(r);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const sx = dx !== 0 ? (r.w / 2 + gap) / Math.abs(dx) : Infinity;
  const sy = dy !== 0 ? (r.h / 2 + gap) / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy, 1);
  return { x: c.x + dx * s, y: c.y + dy * s };
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Distance from the point p to the segment a-b. */
export function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Distance between the segments a-b and c-d (0 when they cross). */
export function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  if (side(c, d, a) * side(c, d, b) < 0 && side(a, b, c) * side(a, b, d) < 0) return 0;
  return Math.min(pointSegmentDistance(a, c, d), pointSegmentDistance(b, c, d), pointSegmentDistance(c, a, b), pointSegmentDistance(d, a, b));
}

/** True when the way a-b (world) comes nearer than `reach` to the line of a pen stroke (its
 *  points, also when the stroke is rotated). For the eraser. */
export function penTouches(el: PenElement, a: Point, b: Point, reach: number): boolean {
  const la = worldToLocal(el, a);
  const lb = worldToLocal(el, b);
  const p = el.points;
  if (p.length < 4) return p.length >= 2 && pointSegmentDistance({ x: p[0]!, y: p[1]! }, la, lb) <= reach;
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (segmentDistance(la, lb, { x: p[i]!, y: p[i + 1]! }, { x: p[i + 2]!, y: p[i + 3]! }) <= reach) return true;
  }
  return false;
}

/** The line of a shape (where its stroke is drawn), as a closed polygon in its own axes. An
 *  ellipse: 48 points. */
export function shapeOutline(el: ShapeElement): Point[] {
  const sw = el.stroke || 3;
  if (el.kind === 'ellipse') {
    const rx = Math.max(0, el.w / 2 - sw / 2);
    const ry = Math.max(0, el.h / 2 - sw / 2);
    return Array.from({ length: 48 }, (_, i) => {
      const t = (i / 48) * Math.PI * 2;
      return { x: el.w / 2 + rx * Math.cos(t), y: el.h / 2 + ry * Math.sin(t) };
    });
  }
  const a = sw / 2;
  return [
    { x: a, y: a },
    { x: el.w - a, y: a },
    { x: el.w - a, y: el.h - a },
    { x: a, y: el.h - a },
  ];
}

/** True when the point (in the axes of the shape) is inside its line. */
function inOutline(el: ShapeElement, p: Point, inset = 0): boolean {
  const sw = el.stroke || 3;
  if (el.kind === 'ellipse') {
    const rx = el.w / 2 - sw / 2 - inset;
    const ry = el.h / 2 - sw / 2 - inset;
    if (rx <= 0 || ry <= 0) return false;
    return ((p.x - el.w / 2) / rx) ** 2 + ((p.y - el.h / 2) / ry) ** 2 < 1;
  }
  const a = sw / 2 + inset;
  return p.x > a && p.x < el.w - a && p.y > a && p.y < el.h - a;
}

/** True when the way a-b (world) comes nearer than `reach` to the line of a shape (also when it
 *  is rotated). A filled shape: also inside it. For the eraser. */
export function shapeTouches(el: ShapeElement, a: Point, b: Point, reach: number): boolean {
  const la = worldToLocal(el, a);
  const lb = worldToLocal(el, b);
  if (el.fill !== 'none' && (inOutline(el, la) || inOutline(el, lb))) return true;
  const o = shapeOutline(el);
  for (let i = 0; i < o.length; i++) {
    if (segmentDistance(la, lb, o[i]!, o[(i + 1) % o.length]!) <= reach) return true;
  }
  return false;
}

/** True when the area r (world) is inside a shape without fill and does not touch its line: an
 *  area select there does not select the shape (only the line of a shape can be
 *  clicked). */
export function insideShape(el: ShapeElement, r: Rect): boolean {
  if (el.fill !== 'none') return false;
  const sw = el.stroke || 3;
  const corners = [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x, y: r.y + r.h },
  ];
  // The shape is convex: all four corners inside, the whole area is inside.
  return corners.every((c) => inOutline(el, worldToLocal(el, c), sw / 2));
}

/** True when the world point is inside a shape (in its line, also without fill). */
export function inShape(el: ShapeElement, p: Point): boolean {
  return inOutline(el, worldToLocal(el, p));
}
