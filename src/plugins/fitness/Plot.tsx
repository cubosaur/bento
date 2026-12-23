import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { inPage } from '../../lib/zoom';

/* The drawing of Fitness: a plot is drawn at the width it has (a line stays 2 px, a letter stays
 * a letter), and says where the pointer or the finger is over it. */

export const r1 = (n: number): number => Math.round(n * 10) / 10;
export const clamp = (n: number, a: number, b: number): number => Math.max(a, Math.min(b, n));
/** A scale: from [a, b] to [x, y]. */
export const scale =
  (a: number, b: number, x: number, y: number) =>
  (v: number): number =>
    b === a ? (x + y) / 2 : x + ((v - a) / (b - a)) * (y - x);

export const path = (pts: [number, number][]): string => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`).join('');

/** A column: round at its end, square on the line it stands on. */
export function Col({ x, y, w, base, color, dim }: { x: number; y: number; w: number; base: number; color: string; dim?: boolean }) {
  const r = Math.min(4, w / 2, Math.max(0, base - y));
  return <path d={`M${r1(x)} ${base}V${r1(y + r)}q0 ${-r} ${r} ${-r}h${r1(Math.max(0, w - 2 * r))}q${r} 0 ${r} ${r}V${base}z`} style={{ fill: color }} opacity={dim ? 0.55 : 1} />;
}

/** The end of a line: the number of now. */
export const Dot = ({ x, y, color, r = 4 }: { x: number; y: number; color: string; r?: number }) => <circle cx={r1(x)} cy={r1(y)} r={r} style={{ fill: color, stroke: 'var(--panel)', strokeWidth: 2 }} />;

export const Line = ({ d, color }: { d: string; color: string }) => <path d={d} fill="none" style={{ stroke: color, strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' }} />;

/** `move`: where the pointer is, from 0 to 1 of the width (null: not over it). */
export function Plot({ h, label, draw, move }: { h: number; label: string; draw: (w: number) => ReactNode; move?: (f: number | null, w: number) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setW(Math.round(inPage(el.getBoundingClientRect().width)));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <svg
      ref={ref}
      className="ft-plot"
      role="img"
      aria-label={label}
      height={h}
      viewBox={`0 0 ${w || 1} ${h}`}
      // (A finger that moves along a plot reads it; it does not turn the page of the week: App.tsx.)
      data-no-swipe={move ? '' : undefined}
      onPointerMove={
        move &&
        ((e) => {
          const b = e.currentTarget.getBoundingClientRect();
          if (b.width) move(clamp((e.clientX - b.left) / b.width, 0, 1), inPage(b.width));
        })
      }
      onPointerLeave={move && (() => move(null, w))}
      onPointerCancel={move && (() => move(null, w))}
    >
      {w > 0 && draw(w)}
    </svg>
  );
}

/** As many points of a day as the width can show: the mean of those that fall on the same pixels. */
export function thin(list: [number, number][], w: number): [number, number][] {
  const step = Math.max(1, (1440 / Math.max(w, 1)) * 1.5);
  const out: [number, number][] = [];
  let at = -Infinity;
  let m = 0;
  let v = 0;
  let n = 0;
  const put = () => n && out.push([m / n, v / n]);
  for (const p of list) {
    if (p[0] - at >= step) {
      put();
      at = p[0];
      m = v = n = 0;
    }
    m += p[0];
    v += p[1];
    n++;
  }
  put();
  return out;
}

/** Round steps for an axis: at most `most` of them above the lowest. */
export function ticks(lo: number, hi: number, most = 3, steps?: number[]): number[] {
  const span = Math.max(hi - lo, 1e-9);
  const list = steps ?? [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10_000, 20_000, 50_000];
  const step = list.find((s) => span / s <= most) ?? list[list.length - 1];
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}
