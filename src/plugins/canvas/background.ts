// The ground of a canvas: plain, dots or grid lines. The grid is in the units of the
// canvas, and its density on the screen stays in a range at every zoom: zoomed out, every second
// dot or line fades out; zoomed in, new ones fade in between. One choice for all canvases
// (prefs.ts), white on the dark look and black on the light one.
//
// The dots: one sharp screen pixel each, 16 px apart at 100 %, all of the same grey. They are
// drawn on a canvas (DotLayer), each on a whole screen pixel: CSS gradients made soft, larger dots.

import type { Camera } from './geometry';
import type { Background } from './prefs';

/** Distance of the grid in world px (Miro: 24). */
const BASE = 24;
/** Distance of the fine grid on the screen: from MIN to 2 MIN px. */
const MIN = 16;
/** Strength of the lines at the intensity 1 (version 1.13: 1.4 times the strength of versions
 *  1.9 to 1.12, so the default 0.5 is a little softer than before). */
const LINE_ALPHA = 0.105;
/** The dots: DOT_BASE world px apart, from DOT_MIN to 2 DOT_MIN px on the
 *  screen; at the intensity 0.5, white at 0.2345 on the canvas grey #1d1d1d gives #525252, the
 *  grey of the PureRef dots. */
const DOT_BASE = 16;
const DOT_MIN = 8;
const DOT_ALPHA = 0.469;
/** Room around the view on the dot canvas (CSS px): a pan only moves the canvas, up to this far. */
const DOT_MARGIN = 192;

/** Strength of the dots and lines: 0.1 to 1. */
const INTENSITY_MIN = 0.1;
/** Dark dots on a light ground stand out less than light ones on a dark ground. */
const ON_LIGHT = 1.25;

/** The colour of a dot or line, on the look that shows. */
const dotColor = (alpha: number, light: boolean) => `rgba(${light ? '0,0,0' : '255,255,255'},${Math.min(1, alpha * (light ? ON_LIGHT : 1)).toFixed(4)})`;

/** The pattern of a background for one zoom: it is drawn on a layer one tile
 *  larger than the view, from its top-left corner, and a pan only moves that layer (x, y: less
 *  than one tile left and up), so a pan paints nothing. key: the same key, the same pattern. */
export interface BackgroundLayer {
  key: string;
  backgroundImage: string;
  backgroundSize: string;
  tile: number;
  x: number;
  y: number;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
const px = (v: number) => `${Math.round(v * 100) / 100}px`;

/** The grid layer of the canvas for the camera and the intensity (0.1 to 1). Null: plain or
 *  dots (DotLayer). */
export function backgroundLayer(kind: Background, cam: Camera, intensity: number, light: boolean): BackgroundLayer | null {
  if (kind !== 'grid' || !(cam.z > 0)) return null;
  const k = Math.min(1, Math.max(INTENSITY_MIN, intensity));
  // The fine grid: the base distance times a power of 2, MIN to 2 MIN px on the screen.
  let s = BASE * cam.z;
  while (s < MIN) s *= 2;
  while (s >= 2 * MIN) s /= 2;
  // Every second dot or line (distance 2 s) shows fully; the ones between fade in as the
  // fine grid gets wider. At the change of step both ends look the same: no jump.
  const t = (s - MIN) / MIN;
  const tile = 2 * s;
  // The pattern repeats every tile: the zoom changes it in small steps only (no new paint for
  // a tiny change of zoom).
  const q = (v: number) => Math.round(v * 100) / 100;
  const line = (dir: 'right' | 'bottom') => {
    const full = dotColor(LINE_ALPHA * k, light);
    const fine = dotColor(LINE_ALPHA * k * t, light);
    return `linear-gradient(to ${dir}, ${full} 0 1px, transparent 1px ${px(s)}, ${fine} ${px(s)} ${px(s + 1)}, transparent ${px(s + 1)})`;
  };
  return { key: `g${q(tile)}:${k}:${light}`, backgroundImage: `${line('right')}, ${line('bottom')}`, backgroundSize: `${px(tile)} ${px(tile)}`, tile, x: mod(cam.x, tile) - tile, y: mod(cam.y, tile) - tile };
}

/** The dots on a canvas element a little larger than the view (DOT_MARGIN on
 *  each side). A pan only moves it, in whole screen pixels; it is drawn again for a new zoom,
 *  intensity or size, or when a pan comes to the end of the margin. */
export class DotLayer {
  private key = '';
  /** The camera of the last drawing (CSS px). */
  private at = { x: 0, y: 0 };
  /** The two rows of dots that draw copies (see draw). */
  private rows: HTMLCanvasElement | undefined;

  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  /** Show the dots for the camera on a view of w x h CSS px; cam null: no dots. */
  update(cam: Camera | null, w: number, h: number, intensity: number, light: boolean): void {
    const c = this.canvas;
    if (!cam || !(cam.z > 0) || !(w > 0) || !(h > 0)) {
      if (this.key) {
        this.key = '';
        c.style.display = 'none';
      }
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    const m = Math.round(DOT_MARGIN * dpr) / dpr;
    // The fine step: the base distance times a power of 2, DOT_MIN to 2 DOT_MIN px on the screen.
    let s = DOT_BASE * cam.z;
    while (s < DOT_MIN) s *= 2;
    while (s >= 2 * DOT_MIN) s /= 2;
    const k = Math.min(1, Math.max(INTENSITY_MIN, intensity));
    const key = `${Math.round(s * 1000)}:${k}:${w}x${h}@${dpr}:${light}`;
    const far = Math.abs(cam.x - this.at.x) > m || Math.abs(cam.y - this.at.y) > m;
    if (key !== this.key || far) {
      this.key = key;
      this.at = { x: cam.x, y: cam.y };
      this.draw(cam, s, k, w + 2 * m, h + 2 * m, m, dpr, light);
      c.style.display = '';
    }
    const tx = Math.round((cam.x - this.at.x - m) * dpr) / dpr;
    const ty = Math.round((cam.y - this.at.y - m) * dpr) / dpr;
    c.style.transform = `translate(${tx}px, ${ty}px)`;
  }

  /** The dots of the camera on a canvas of cw x ch CSS px, its top-left corner m px left of and
   *  above the view. Every second dot (both ways) is full; the others fade in as the step on the
   *  screen gets wider (s from DOT_MIN to 2 DOT_MIN): at the change of step both look the same. */
  private draw(cam: Camera, s: number, k: number, cw: number, ch: number, m: number, dpr: number, light: boolean): void {
    const c = this.canvas;
    const W = Math.round(cw * dpr);
    const H = Math.round(ch * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
      c.style.width = `${W / dpr}px`;
      c.style.height = `${H / dpr}px`;
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const full = DOT_ALPHA * k;
    const fine = full * ((s - DOT_MIN) / DOT_MIN);
    // One screen pixel (two on a screen at 300 % or more).
    const d = Math.max(1, Math.round(dpr * 0.67));
    // Dot i is at the world point i * (s / z): on the canvas (size n), at (cam + i s + m) CSS px.
    const pos = (o: number, n: number) => {
      const out: { p: number; even: boolean }[] = [];
      for (let i = Math.ceil((-m - o) / s); o + i * s + m < n; i++) out.push({ p: Math.round((o + i * s + m) * dpr - d / 2), even: i % 2 === 0 });
      return out;
    };
    const xs = pos(cam.x, cw);
    const ys = pos(cam.y, ch);
    // Two rows, drawn once: one with the full dots (and fine ones between), one with fine dots
    // only. Each row of dots is a copy of one of them.
    const rows = (this.rows ??= document.createElement('canvas'));
    rows.width = W;
    rows.height = 2 * d;
    const r = rows.getContext('2d')!;
    for (const x of xs) {
      r.fillStyle = dotColor(x.even ? full : fine, light);
      r.fillRect(x.p, 0, d, d);
      if (fine > 0.002) {
        r.fillStyle = dotColor(fine, light);
        r.fillRect(x.p, d, d, d);
      }
    }
    for (const y of ys) {
      if (!y.even && fine <= 0.002) continue;
      ctx.drawImage(rows, 0, y.even ? 0 : d, W, d, 0, y.p, W, d);
    }
    c.dataset.step = String(Math.round(2 * s * 100) / 100);
  }
}
