// Pen strokes: the outline (perfect-freehand), fewer points for a smaller
// file, and what the eraser touches.

import getStroke from 'perfect-freehand';
import { pointSegment, type Point } from './geometry';

/** SVG path of a pen stroke: the outline of perfect-freehand, drawn with curves through the
 *  middle points of its sides (straight sides look like corners on fast strokes). */
export function penPath(points: number[], size: number, last = false): string {
  const pts: [number, number][] = [];
  for (let i = 0; i + 1 < points.length; i += 2) pts.push([points[i], points[i + 1]]);
  // last: the stroke is finished, it goes up to its last point (while you draw it trails a little).
  const o = getStroke(pts, { size, thinning: 0.4, smoothing: 0.65, streamline: 0.45, simulatePressure: true, last });
  if (o.length < 4) return '';
  const f = (v: number) => v.toFixed(2);
  const mid = (a: number[], b: number[]) => `${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}`;
  let d = `M${f(o[0][0])} ${f(o[0][1])}Q${f(o[1][0])} ${f(o[1][1])} ${mid(o[1], o[2])}T`;
  for (let i = 2; i < o.length - 1; i++) d += `${mid(o[i], o[i + 1])} `;
  return d + 'Z';
}

/** Outlines of finished strokes: the points of a stroke that did not change are the same array. */
const shapes = new WeakMap<number[], { size: number; d: string; line: string }>();

export function penShape(points: number[], size: number): { d: string; line: string } {
  const hit = shapes.get(points);
  if (hit && hit.size === size) return hit;
  let line = '';
  for (let i = 0; i + 1 < points.length; i += 2) line += `${points[i]},${points[i + 1]} `;
  const shape = { size, d: penPath(points, size, true), line };
  shapes.set(points, shape);
  return shape;
}

/** Fewer points for the same line (Ramer-Douglas-Peucker): no point moves more than tol. */
export function simplify(points: number[], tol: number): number[] {
  const n = points.length / 2;
  if (n < 3) return points;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  const at = (i: number): Point => ({ x: points[i * 2], y: points[i * 2 + 1] });
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let far = -1;
    let max = tol;
    for (let i = a + 1; i < b; i++) {
      const d = pointSegment(at(i), at(a), at(b));
      if (d > max) {
        max = d;
        far = i;
      }
    }
    if (far > 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i * 2], points[i * 2 + 1]);
  return out;
}
