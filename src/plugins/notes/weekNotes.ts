// The weekly notes (1.69): cards, each with a
// title, a tag and blocks. A block is text (lines and points, points inside points), a picture or
// a sketch. Saved as one JSON text in the D1 table week_pages (body, { v: 3, cards }); pictures
// are in R2 (asset = the id of /api/media/<id>).
//
// Until 1.69 the notes of a week were a canvas ({ v: 2, els }, canvas/model.ts). Such a week is
// turned into cards when it is read (fromCanvas): every text of the canvas is a card with the
// same text, and its drawings and pictures are a card of their own. The ids come from the ids of
// the canvas, so two devices make the same cards. The canvas as it was stays in the database
// (week_pages.canvas, migration 0011): nothing of it is deleted.

import { parseDoc, type El, type PenEl } from './canvas/model';

export interface Stroke {
  id: string;
  /** A key of INK (canvas/palette.ts). */
  color: string;
  /** The width of the line, in units of the sketch. */
  size: number;
  /** x0, y0, x1, y1 … in units of the sketch (SKETCH_W wide). */
  points: number[];
}

export type Block =
  | { id: string; type: 'text'; html: string }
  | { id: string; type: 'image'; asset: string; nw: number; nh: number }
  | { id: string; type: 'sketch'; h: number; strokes: Stroke[] };

export type TextBlock = Extract<Block, { type: 'text' }>;
export type SketchBlock = Extract<Block, { type: 'sketch' }>;

export interface Card {
  id: string;
  title: string;
  /** The colour the card is tinted with (a key of TINTS), or none. Since 1.70, in place of a tag. */
  tint: string | null;
  blocks: Block[];
}

/** The colours a card can be tinted with, in the order of its menu (their values: TAG_COLORS). */
export const TINTS = [
  { id: 'red', name: 'Red' },
  { id: 'orange', name: 'Orange' },
  { id: 'yellow', name: 'Yellow' },
  { id: 'green', name: 'Green' },
  { id: 'teal', name: 'Teal' },
  { id: 'blue', name: 'Blue' },
  { id: 'purple', name: 'Purple' },
  { id: 'pink', name: 'Pink' },
  { id: 'grey', name: 'Grey' },
] as const;

export interface Notes {
  cards: Card[];
}

/** A new note asked for from outside the notes (1.84: the two note widgets of Android, App.tsx:
 *  __bentoOpen): the notes of the week of today make it at their top, as New note does, once they
 *  are on the page (WeeklyNotes), if that is within a few seconds. */
let noteAsked = 0;
export function askNewNote(): void {
  noteAsked = Date.now();
  window.dispatchEvent(new Event('bento-note'));
}
/** A new note was asked for a moment ago and is not made yet. */
export const newNoteWaits = (): boolean => noteAsked > 0 && Date.now() - noteAsked < 15_000;
/** True once for each ask that is still fresh. */
export function takeNewNote(): boolean {
  const fresh = newNoteWaits();
  noteAsked = 0;
  return fresh;
}

/** A sketch is this many units wide, whatever the width of its card: it is drawn to fit. */
export const SKETCH_W = 600;
/** How high a new sketch is, and the most it grows to (units). */
export const SKETCH_H = 300;
export const SKETCH_MAX_H = 1600;

// ---------- the text of a block: a small, safe subset of HTML ----------

/** The colours of a highlight (the bar over selected words). */
export const MARKS = ['hl-y', 'hl-g', 'hl-r'] as const;

const INLINE: Record<string, string> = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', S: 's', STRIKE: 's', DEL: 's', A: 'a', MARK: 'mark' };
const SKIP = /^(SCRIPT|STYLE|IFRAME|OBJECT|TEMPLATE|SVG|IMG|VIDEO|AUDIO|BUTTON|INPUT|TEXTAREA|SELECT)$/;
const BLOCK = /^(DIV|P|H[1-6]|BLOCKQUOTE|PRE|SECTION|ARTICLE|HEADER|FOOTER)$/;

const safeHref = (href: string | null) => (href && /^(https?:|mailto:)/i.test(href.trim()) ? href.trim() : null);

/** The inline content of a node: text, b, i, s, a link, a highlight, a break. */
function inline(from: Node, to: Node, doc: Document): void {
  for (const node of [...from.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) {
      to.appendChild(doc.createTextNode(node.textContent ?? ''));
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as HTMLElement;
    if (SKIP.test(el.tagName)) continue;
    if (el.tagName === 'BR') {
      to.appendChild(doc.createElement('br'));
      continue;
    }
    const tag = INLINE[el.tagName];
    if (!tag) {
      inline(el, to, doc);
      continue;
    }
    const out = doc.createElement(tag);
    if (tag === 'a') {
      const href = safeHref(el.getAttribute('href'));
      if (!href) {
        inline(el, to, doc);
        continue;
      }
      out.setAttribute('href', href);
    }
    if (tag === 'mark') {
      const kind = MARKS.find((m) => el.classList.contains(m)) ?? 'hl-y';
      out.className = kind;
    }
    inline(el, out, doc);
    if (out.textContent) to.appendChild(out);
  }
}

/** A list: its rows, and lists inside it (Chrome puts the list of an indented point right into
 *  the list, next to the rows). */
function list(from: Element, doc: Document): HTMLElement {
  const ul = doc.createElement('ul');
  let loose: HTMLElement | null = null;
  for (const node of [...from.childNodes]) {
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : null;
    if (el && (el.tagName === 'LI' || el.tagName === 'UL' || el.tagName === 'OL')) {
      loose = null;
      if (el.tagName === 'LI') ul.appendChild(row(el, doc));
      else ul.appendChild(list(el, doc));
    } else if (node.textContent?.trim()) {
      if (!loose) {
        loose = doc.createElement('li');
        ul.appendChild(loose);
      }
      inline(el ?? wrapText(node, doc), loose, doc);
    }
  }
  return ul;
}

function wrapText(node: Node, doc: Document): Node {
  const span = doc.createElement('span');
  span.appendChild(doc.createTextNode(node.textContent ?? ''));
  return span;
}

/** A row of a list: its text, and the lists inside it. */
function row(from: Element, doc: Document): HTMLElement {
  const li = doc.createElement('li');
  for (const node of [...from.childNodes]) {
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : null;
    if (el && (el.tagName === 'UL' || el.tagName === 'OL')) li.appendChild(list(el, doc));
    else if (el && BLOCK.test(el.tagName)) inline(el, li, doc);
    else {
      const box = doc.createElement('span');
      box.appendChild(node.cloneNode(true));
      inline(box, li, doc);
    }
  }
  if (!li.childNodes.length) li.appendChild(doc.createElement('br'));
  return li;
}

/** The lines of a text at the top: each a div (a line of text) or a ul (points). A div with
 *  blocks inside is opened up; text that stands loose becomes a line. */
function lines(from: Node, to: HTMLElement, doc: Document): void {
  let cur: HTMLElement | null = null;
  const flush = () => {
    if (cur) to.appendChild(cur);
    cur = null;
  };
  for (const node of [...from.childNodes]) {
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : null;
    if (el && SKIP.test(el.tagName)) continue;
    if (el && (el.tagName === 'UL' || el.tagName === 'OL')) {
      flush();
      to.appendChild(list(el, doc));
    } else if (el && BLOCK.test(el.tagName)) {
      flush();
      if ([...el.children].some((c) => BLOCK.test(c.tagName) || c.tagName === 'UL' || c.tagName === 'OL')) lines(el, to, doc);
      else {
        const div = doc.createElement('div');
        inline(el, div, doc);
        to.appendChild(div);
      }
    } else if (el && el.tagName === 'BR') {
      // A break at the top ends a line ("a<br>b": two lines; a break alone: an empty line).
      if (!cur) cur = doc.createElement('div');
      flush();
    } else {
      if (!cur) cur = doc.createElement('div');
      const box = doc.createElement('span');
      box.appendChild(node.cloneNode(true));
      inline(box, cur, doc);
    }
  }
  flush();
  // A line with no text is an empty line: one break, so the caret has a place in it.
  for (const div of [...to.children]) if (div.tagName === 'DIV' && !div.textContent?.trim()) div.replaceChildren(doc.createElement('br'));
}

const htmlParser = new DOMParser();

/** HTML of the text of a block: lines (div) and points (ul, li), with bold, italic, strike,
 *  links and highlights; nothing else, and no attributes but a link's address and the colour
 *  of a highlight. Empty lines at the end go. */
export function cleanHtml(html: string): string {
  const doc = htmlParser.parseFromString(`<body>${html}</body>`, 'text/html');
  const out = document.createElement('div');
  lines(doc.body, out, document);
  while (out.lastElementChild?.tagName === 'DIV' && !out.lastElementChild.textContent?.trim()) out.lastElementChild.remove();
  return out.innerHTML;
}

/** A text with nothing written in it. */
export const isEmptyText = (html: string) => !html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();

// ---------- reading and saving ----------

const str = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function block(b: unknown): Block | null {
  if (!b || typeof b !== 'object') return null;
  const o = b as Record<string, unknown>;
  if (!str(o.id)) return null;
  if (o.type === 'text' && str(o.html)) return { id: o.id, type: 'text', html: cleanHtml(o.html) };
  if (o.type === 'image' && str(o.asset) && num(o.nw) && num(o.nh)) return { id: o.id, type: 'image', asset: o.asset, nw: o.nw, nh: o.nh };
  if (o.type === 'sketch' && num(o.h) && Array.isArray(o.strokes)) {
    const strokes = o.strokes.filter((s): s is Stroke => !!s && str(s.id) && str(s.color) && num(s.size) && Array.isArray(s.points) && s.points.every(num));
    return { id: o.id, type: 'sketch', h: Math.min(SKETCH_MAX_H, Math.max(60, o.h)), strokes };
  }
  return null;
}

function card(c: unknown): Card | null {
  if (!c || typeof c !== 'object') return null;
  const o = c as Record<string, unknown>;
  if (!str(o.id) || !Array.isArray(o.blocks)) return null;
  // (A sketch with no line was left as it was made: it goes.)
  const blocks = o.blocks.map(block).filter((b): b is Block => !!b && !(b.type === 'sketch' && !b.strokes.length));
  const tint = str(o.tint) && TINTS.some((t) => t.id === o.tint) ? o.tint : null;
  return tidy({ id: o.id, title: str(o.title) ? o.title : '', tint, blocks });
}

/** The notes of a saved body: cards, or the canvas of before 1.69 turned into cards. */
export function parseNotes(body: string): Notes {
  if (!body.trim()) return { cards: [] };
  try {
    const doc = JSON.parse(body) as { v?: unknown; cards?: unknown };
    if (doc && typeof doc === 'object' && doc.v === 3 && Array.isArray(doc.cards)) return { cards: doc.cards.map(card).filter((c): c is Card => !!c) };
  } catch {
    // Not JSON: plain text of version 0.1 (canvas/model.ts reads it).
  }
  return fromCanvas(parseDoc(body));
}

export function serializeNotes(notes: Notes): string {
  return notes.cards.length ? JSON.stringify({ v: 3, cards: notes.cards }) : '';
}

/** The ids of the cards of a saved body. */
export const notesIds = (body: string): Set<string> => new Set(parseNotes(body).cards.map((c) => c.id));

/** Two devices saved the same week: keep what each of them did. `base`: the notes as this device
 *  last had them from the server, the notes both started from. Card by card: one that only one
 *  side changed is as that side has it, one deleted on one side and not changed on the other goes,
 *  and one both changed is kept twice (this device's, and right after it the other one's), so
 *  nothing typed is lost. Cards the other device added come in at the top, as a new card does.
 *  (Until 1.76 every card this device had stayed as it was here, and the other device's changes
 *  to those cards were dropped.) `fresh`: ids for the second copy of a card. */
export function mergeNotes(local: Notes, server: Notes, base: Notes, fresh: () => string): Notes {
  const was = new Map(base.cards.map((c) => [c.id, JSON.stringify(c)]));
  const theirs = new Map(server.cards.map((c) => [c.id, c]));
  const here = new Set(local.cards.map((c) => c.id));
  const changed = (c: Card) => JSON.stringify(c) !== was.get(c.id);
  const cards: Card[] = [];
  // Added there, or deleted here but changed there: in again, at the top.
  for (const c of server.cards) if (!here.has(c.id) && (!was.has(c.id) || changed(c))) cards.push(c);
  for (const c of local.cards) {
    const t = theirs.get(c.id);
    if (!was.has(c.id)) cards.push(c); // added here
    else if (!t) {
      if (changed(c)) cards.push(c); // deleted there, but changed here: kept
    } else if (!changed(t)) cards.push(c);
    else if (!changed(c)) cards.push(t);
    else if (JSON.stringify(c) === JSON.stringify(t)) cards.push(c);
    else cards.push(c, { ...t, id: fresh(), blocks: t.blocks.map((b) => ({ ...b, id: fresh() })) });
  }
  return { cards };
}

// ---------- the canvas of before ----------

/** Text elements in the order they are read: top to bottom, and left to right on one height. */
const reading = (a: El, b: El) => (Math.abs(a.y - b.y) < 24 ? a.x - b.x : a.y - b.y);

function strokesOf(pens: PenEl[]): { strokes: Stroke[]; h: number } {
  const abs = pens.map((el) => {
    const cx = el.x + el.w / 2;
    const cy = el.y + el.h / 2;
    const r = ((el.r ?? 0) * Math.PI) / 180;
    const cos = Math.cos(r);
    const sin = Math.sin(r);
    const pts: number[] = [];
    for (let i = 0; i + 1 < el.points.length; i += 2) {
      const x = el.x + el.points[i] - cx;
      const y = el.y + el.points[i + 1] - cy;
      pts.push(cx + x * cos - y * sin, cy + x * sin + y * cos);
    }
    return { el, pts };
  });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { pts } of abs)
    for (let i = 0; i + 1 < pts.length; i += 2) {
      minX = Math.min(minX, pts[i]);
      maxX = Math.max(maxX, pts[i]);
      minY = Math.min(minY, pts[i + 1]);
      maxY = Math.max(maxY, pts[i + 1]);
    }
  const pad = 24;
  const k = Math.min(1, SKETCH_W / (maxX - minX + 2 * pad));
  const round = (v: number) => Math.round(v * 10) / 10;
  const strokes = abs.map(({ el, pts }) => ({ id: `k-${el.id}`, color: el.color, size: round(el.stroke * k), points: pts.map((v, i) => round((v - (i % 2 ? minY : minX) + pad) * k)) }));
  return { strokes, h: Math.min(SKETCH_MAX_H, Math.max(120, (maxY - minY + 2 * pad) * k)) };
}

/** The canvas of a week as cards: each text a card with that text, the drawings (one sketch)
 *  and pictures in a card of their own after them. */
export function fromCanvas(els: El[]): Notes {
  const cards: Card[] = els
    .filter((el) => el.type === 'text')
    .sort(reading)
    .map((el) => ({ id: `c-${el.id}`, title: '', tint: null, blocks: [{ id: `t-${el.id}`, type: 'text' as const, html: el.type === 'text' ? cleanHtml(el.html) : '' }] }))
    .filter((c) => !isEmptyText((c.blocks[0] as TextBlock).html));
  const pens = els.filter((el): el is PenEl => el.type === 'pen' && el.points.length >= 2);
  const images = els.filter((el) => el.type === 'image').sort(reading);
  if (pens.length || images.length) {
    const blocks: Block[] = [];
    if (pens.length) blocks.push({ id: 's-canvas', type: 'sketch', ...strokesOf(pens) });
    for (const el of images) if (el.type === 'image') blocks.push({ id: `i-${el.id}`, type: 'image', asset: el.asset, nw: el.nw, nh: el.nh });
    cards.push(tidy({ id: 'c-canvas', title: '', tint: null, blocks }));
  }
  return { cards };
}

// ---------- changes ----------

/** A card as it is kept: text blocks next to each other are one, and the last block is text
 *  (a place to write after a picture or a sketch). */
export function tidy(c: Card): Card {
  const blocks: Block[] = [];
  for (const b of c.blocks) {
    const last = blocks[blocks.length - 1];
    if (b.type === 'text' && last?.type === 'text') {
      blocks[blocks.length - 1] = { ...last, html: isEmptyText(b.html) ? last.html : isEmptyText(last.html) ? b.html : last.html + b.html };
    } else blocks.push(b);
  }
  if (blocks[blocks.length - 1]?.type !== 'text') blocks.push({ id: `t-${c.id}-${blocks.length}`, type: 'text', html: '' });
  // An empty text between two other blocks is no place to write: it goes.
  return { ...c, blocks: blocks.filter((b, i) => !(b.type === 'text' && i > 0 && i < blocks.length - 1 && isEmptyText(b.html))) };
}

export const withCard = (notes: Notes, c: Card): Notes => ({ cards: notes.cards.map((x) => (x.id === c.id ? c : x)) });

export function moveCard(notes: Notes, id: string, to: number): Notes {
  const from = notes.cards.findIndex((c) => c.id === id);
  if (from < 0) return notes;
  const cards = [...notes.cards];
  const [moved] = cards.splice(from, 1);
  cards.splice(Math.max(0, Math.min(cards.length, to)), 0, moved);
  return { cards };
}
