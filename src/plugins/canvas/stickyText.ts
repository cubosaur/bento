// Sticky notes: the text is in the centre, and as large as the note allows (Miro style).
// Word widths come from a canvas at one size: widths grow in proportion to the font size.

import { cssFont, fontReady, fontsVersion, loadFont } from './fonts';

/** Padding of the text and size of the folded corner: a part of the note size. */
export const STICKY_PAD = 0.09;
export const STICKY_FOLD = 0.1;
export const STICKY_LINE = 1.3;
/** Largest and smallest font size: a part of the note size. */
const MAX = 0.2;
const MIN = 0.03;
const REF = 100;

let ctx: CanvasRenderingContext2D | null | undefined;
let ctxFont = '';
const widthCache = new Map<string, number>();
const sizeCache = new Map<string, number>();
/** fontsVersion of the cached sizes: a font that loaded later changes them. */
let cacheVersion = -1;

/** Width of s at the reference size. keep: false while the font still loads (the canvas
 *  measures with a fallback font then). */
function measure(s: string, font: string | undefined, keep: boolean): number {
  const key = `${font ?? ''}|${s}`;
  let w = widthCache.get(key);
  if (w === undefined) {
    if (ctx === undefined) ctx = document.createElement('canvas').getContext('2d');
    const f = cssFont(font, false, REF);
    if (ctx && ctxFont !== f) {
      ctx.font = f;
      ctxFont = f;
    }
    // No canvas: about half an em for each character.
    w = ctx ? ctx.measureText(s).width : s.length * REF * 0.5;
    if (!keep) return w;
    if (widthCache.size > 5000) widthCache.clear();
    widthCache.set(key, w);
  }
  return w;
}

/** Number of lines of the text at the reference size in a box `width` wide (as CSS
 *  pre-wrap and break-word wrap it). */
function lineCount(text: string, width: number, font: string | undefined, keep: boolean): number {
  const space = measure(' ', font, keep);
  let lines = 0;
  for (const para of text.split('\n')) {
    lines++;
    let line = 0;
    for (const word of para.split(' ')) {
      let w = measure(word, font, keep);
      if (line > 0 && line + space + w <= width) {
        line += space + w;
        continue;
      }
      if (line > 0) lines++;
      // A word longer than the line breaks into parts.
      while (w > width) {
        lines++;
        w -= width;
      }
      line = w;
    }
  }
  return lines;
}

/** Font size (world px) for the text of a sticky note of size w x h. Views that show it
 *  must render again when fontsVersion changes. */
export function stickyFontSize(text: string, w: number, h: number, font?: string): number {
  const side = Math.min(w, h);
  const max = side * MAX;
  if (!text.trim()) return max;
  if (cacheVersion !== fontsVersion.value) {
    cacheVersion = fontsVersion.value;
    widthCache.clear();
    sizeCache.clear();
  }
  const key = `${Math.round(w)}x${Math.round(h)}:${font ?? ''}:${text}`;
  const hit = sizeCache.get(key);
  if (hit !== undefined) return hit;
  const keep = fontReady(font, text);
  // Not ready: a first size now, the right one when the font has loaded (fontsVersion).
  if (!keep) void loadFont(font, false, text);
  // Room for the text, with a small margin: the browser can break a line a little earlier.
  const aw = (w - 2 * side * STICKY_PAD) * 0.96;
  const ah = (h - 2 * side * STICKY_PAD) * 0.96;
  const fits = (size: number) => {
    return lineCount(text, (aw * REF) / size, font, keep) * size * STICKY_LINE <= ah;
  };
  let lo = side * MIN;
  let hi = max;
  if (fits(hi)) lo = hi;
  else
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
  if (!keep) return lo;
  if (sizeCache.size > 2000) sizeCache.clear();
  sizeCache.set(key, lo);
  return lo;
}
