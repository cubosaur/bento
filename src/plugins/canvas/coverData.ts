import { bounds, union, type Rect } from './geometry';
import type { CanvasElement, PenElement } from './model';

/* What the card of a canvas draws (Cover.tsx) and the words the search looks into. Both are made
 * here when the canvas is saved and kept with it, so the page of the canvases reads no canvas.
 * The picture of a card is not a picture: it is the largest things of the canvas themselves,
 * drawn small, so it follows the look and is sharp. */

export interface Cover {
  v: 1;
  /** The box of all of the canvas. */
  box: Rect;
  els: CanvasElement[];
}

/** The server takes 60 000 characters. */
const COVER_MAX = 56_000;
const MOST = 160;
const WORDS_MAX = 39_000;
/** A line of the pen on a card has no more points than this. */
const PEN_POINTS = 48;

const round = (v: number) => Math.round(v * 10) / 10;

/** A thing with what its small drawing needs. */
function slim(el: CanvasElement): CanvasElement {
  const out = { ...el, x: round(el.x), y: round(el.y), w: round(el.w), h: round(el.h) } as CanvasElement;
  delete out.group;
  delete out.locked;
  delete out.frame;
  if (out.type === 'text' || out.type === 'sticky') out.text = out.text.slice(0, 400);
  if (out.type === 'frame') delete out.base;
  if (out.type === 'pen') {
    const n = out.points.length / 2;
    const step = Math.max(1, Math.ceil(n / PEN_POINTS));
    const pts: number[] = [];
    for (let i = 0; i < n; i += step) pts.push(round(out.points[i * 2]), round(out.points[i * 2 + 1]));
    pts.push(round(out.points[(n - 1) * 2]), round(out.points[(n - 1) * 2 + 1]));
    (out as PenElement).points = pts;
  }
  return out;
}

export function coverOf(all: CanvasElement[]): Cover {
  const box = union(all.map(bounds)) ?? { x: 0, y: 0, w: 0, h: 0 };
  const size = (el: CanvasElement) => {
    const b = bounds(el);
    return Math.max(b.w, 1) * Math.max(b.h, 1) * (el.type === 'image' || el.type === 'frame' ? 4 : 1);
  };
  // The largest first, as many as there is room for; then in their order from the back to the front.
  const picked = new Map<string, CanvasElement>();
  let used = 100;
  for (const el of [...all].sort((a, b) => size(b) - size(a)).slice(0, MOST)) {
    const s = slim(el);
    const n = JSON.stringify(s).length + 1;
    if (used + n > COVER_MAX) continue;
    used += n;
    picked.set(el.id, s);
  }
  // (An arrow whose element is not on the card keeps the end where it shows: without `bind`.)
  const els = all.flatMap((el) => picked.get(el.id) ?? []).map((el) => {
    if (el.type !== 'arrow') return el;
    const free = (e: typeof el.a) => (e.bind && !picked.has(e.bind) ? { x: e.x, y: e.y } : e);
    return { ...el, a: free(el.a), b: free(el.b) };
  });
  return { v: 1, box: { x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) }, els };
}

export function readCover(raw: string): Cover | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as Cover;
    return c.v === 1 && Array.isArray(c.els) && c.els.length && c.box ? c : null;
  } catch {
    return null;
  }
}

/** The words of a canvas: its texts, notes, shapes, frames and links. */
export function wordsOf(all: CanvasElement[]): string {
  const out: string[] = [];
  let used = 0;
  for (const el of all) {
    const said = el.type === 'frame' ? el.name : el.type === 'link' ? `${el.title} ${el.url}` : 'text' in el ? el.text : '';
    if (!said?.trim()) continue;
    used += said.length + 1;
    if (used > WORDS_MAX) break;
    out.push(said.trim());
  }
  return out.join('\n');
}
