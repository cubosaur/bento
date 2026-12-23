// The weekly notes of one week: a list of elements on an endless canvas, back to front.
// It is saved as one JSON text in the D1 table week_pages (body); images are in R2 (asset = the
// id of /api/media/<id>).

import { plainToHtml, sanitize } from './richtext';

interface BaseEl {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, around the centre of the box. */
  r?: number;
}

export interface TextEl extends BaseEl {
  type: 'text';
  /** Cleaned HTML (richtext.ts): text, b, i, s, ul, li, div, br. */
  html: string;
  /** Font size in px at 100 %. */
  size: number;
  /** A key of INK (palette.ts). */
  color: string;
  /** false: the width is set by hand and the text wraps. Otherwise the box is as wide as its text. */
  autoW?: boolean;
}

export interface PenEl extends BaseEl {
  type: 'pen';
  /** x0, y0, x1, y1 … from the top-left corner of the box. */
  points: number[];
  color: string;
  /** Line width in px at 100 %. */
  stroke: number;
}

export interface ImageEl extends BaseEl {
  type: 'image';
  asset: string;
  /** The size of the image file in px. */
  nw: number;
  nh: number;
}

export type El = TextEl | PenEl | ImageEl;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function validEl(e: unknown): e is El {
  if (!e || typeof e !== 'object') return false;
  const el = e as Record<string, unknown>;
  if (typeof el.id !== 'string' || !num(el.x) || !num(el.y) || !num(el.w) || !num(el.h)) return false;
  if (el.r !== undefined && !num(el.r)) return false;
  if (el.type === 'text') return typeof el.html === 'string' && num(el.size) && typeof el.color === 'string';
  if (el.type === 'pen') return Array.isArray(el.points) && el.points.every(num) && typeof el.color === 'string' && num(el.stroke);
  if (el.type === 'image') return typeof el.asset === 'string' && num(el.nw) && num(el.nh);
  return false;
}

/** The elements of a saved body. Text of before version 1.0 (plain text) becomes one text element. */
export function parseDoc(body: string): El[] {
  if (!body.trim()) return [];
  try {
    const doc = JSON.parse(body) as { els?: unknown };
    // Text is cleaned again on the way in: only the tags a text may have reach the page.
    if (doc && typeof doc === 'object' && Array.isArray(doc.els)) return doc.els.filter(validEl).map((el) => (el.type === 'text' ? { ...el, html: sanitize(el.html) } : el));
  } catch {
    // not JSON: plain text of version 0.1
  }
  return [{ id: 'legacy-text', type: 'text', x: 0, y: 0, w: 480, h: 24, html: plainToHtml(body), size: 16, color: 'white', autoW: false }];
}
