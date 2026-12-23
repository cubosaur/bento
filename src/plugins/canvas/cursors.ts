// The rotate cursor: a double arrow on a smooth C curve around the corner, as in
// PureRef (there the arrow has a square corner). It points away from the corner of the box, so it
// turns with the corner (Overlay.tsx RotateZones) and with the item while it turns (Viewport.tsx).

const SIZE = 32;
const MID = SIZE / 2;
/** The C: a part of a circle of radius R, centre GAP px before the hot spot (towards the box),
 *  SPAN degrees to each side. */
const R = 9;
const GAP = 7;
const SPAN = 58;
/** The arrow heads: from the end of the curve, LEN px forward to the tip, BACK px back to the
 *  base, HALF px to each side. */
const LEN = 2.8;
const BACK = 2.2;
const HALF = 3.4;

const f = (v: number) => Math.round(v * 100) / 100;

/** The SVG of the cursor for an item corner in the direction deg (0: right, 90: down). */
function rotateSvg(deg: number): string {
  const cx = MID - GAP;
  const at = (a: number) => ({ x: cx + R * Math.cos(a), y: MID + R * Math.sin(a) });
  const span = (SPAN * Math.PI) / 180;
  // The curve stops at the base of each head (BACK px before its end).
  const trim = BACK / R;
  const a = at(-span + trim);
  const b = at(span - trim);
  const curve = `M${f(a.x)} ${f(a.y)}A${R} ${R} 0 0 1 ${f(b.x)} ${f(b.y)}`;
  // A head at the end of the curve at angle t; dir 1: the curve goes on clockwise there.
  const head = (t: number, dir: number) => {
    const e = at(t);
    const tx = -Math.sin(t) * dir;
    const ty = Math.cos(t) * dir;
    const tip = { x: e.x + tx * LEN, y: e.y + ty * LEN };
    const base = { x: e.x - tx * BACK, y: e.y - ty * BACK };
    return `M${f(tip.x)} ${f(tip.y)}L${f(base.x - ty * HALF)} ${f(base.y + tx * HALF)}L${f(base.x + ty * HALF)} ${f(base.y - tx * HALF)}Z`;
  };
  const heads = head(-span, -1) + head(span, 1);
  return (
    `<svg xmlns='http://www.w3.org/2000/svg' width='${SIZE}' height='${SIZE}' viewBox='0 0 ${SIZE} ${SIZE}'>` +
    `<g transform='rotate(${deg} ${MID} ${MID})' stroke-linecap='round' stroke-linejoin='round'>` +
    `<path d='${curve}' fill='none' stroke='#000' stroke-width='4.2'/>` +
    `<path d='${heads}' fill='#000' stroke='#000' stroke-width='2.2'/>` +
    `<path d='${curve}' fill='none' stroke='#fff' stroke-width='1.9'/>` +
    `<path d='${heads}' fill='#fff' stroke='#fff' stroke-width='0.4'/>` +
    `</g></svg>`
  );
}

const cache = new Map<number, string>();

/** The CSS cursor to rotate an item from a corner in the direction deg (screen degrees: 0 is
 *  right, 90 is down). In steps of 5 degrees: the browser makes each cursor image only once. */
export function rotateCursor(deg: number): string {
  const step = ((Math.round(deg / 5) * 5) % 360 + 360) % 360;
  let c = cache.get(step);
  if (!c) {
    c = `url("data:image/svg+xml,${encodeURIComponent(rotateSvg(step))}") ${MID} ${MID}, crosshair`;
    cache.set(step, c);
  }
  return c;
}

/** The direction of a corner of a box (nw, ne, se, sw) that is turned by deg: 45 degrees
 *  between its two sides. */
export function cornerDeg(corner: string, deg: number): number {
  const base = corner === 'se' ? 45 : corner === 'sw' ? 135 : corner === 'nw' ? 225 : 315;
  return base + deg;
}
