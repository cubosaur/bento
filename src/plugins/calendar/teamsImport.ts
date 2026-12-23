import type { Worker as OcrWorker } from 'tesseract.js';
import type { CalEvent, Role } from '../../lib/api';
import { addDays, fromIso, weekdayOf } from '../../lib/dates';
import { Signal } from '../../lib/signal';
import { suggestRole, suggestTag } from '../../lib/tagMemory';
import type { TagTree } from '../../lib/tags';
import { analyzeGrid, blockTimes, roleOfFill, textLeft, type Box, type Grid } from './teamsGrid';
import { occursOn } from './events';

/* Meetings from a screenshot of the week of Microsoft Teams (version 1.24): one way. The
 * screenshot is read on this device: teamsGrid.ts finds the grid and the blocks, and the
 * words are read by Tesseract (tesseract.js, in a worker of the page; its program and its English
 * are files of Bento under /ocr/, built from node_modules by vite.config.ts). Nothing of the
 * screenshot leaves the device: only the events the person adds are saved, as own events of
 * Bento that can be changed and deleted. The colour of a Teams category says how the person takes
 * part (teamsGrid.ts: roleOfFill).
 *
 * The same week can be pasted again (1.33): what is in the calendar already stays, a meeting that
 * moved in Teams moves, a new one is added, and a meeting of Teams that is not in the screenshot
 * any more is removed (planImport). Only events that came from Teams are moved or removed, and
 * only where the screenshot shows them. */

/** The Calendar page opens the import with this (a pasted or dropped screenshot, or none: the
 *  button at the top). */
export const teamsAsk = new Signal<{ image: Blob | null } | null>(null);

export interface Found {
  key: string;
  /** The column of its (first) day, 0 for the first column of the screenshot. */
  col: number;
  /** An all-day event: its last column. */
  colEnd: number;
  start: number | null;
  end: number | null;
  title: string;
  place: string;
  role: Role | null;
}

/** What a screenshot shows: how many days, the hours of its grid (minutes from midnight), and
 *  whether it has the band of all-day events. */
export interface View {
  cols: number;
  from: number;
  to: number;
  allDay: boolean;
}

export interface Reading {
  /** The day of the first column. */
  first: string;
  /** The day numbers read above the columns could not all be put on one week. */
  unsure: boolean;
  found: Found[];
  view: View;
}

export class ReadError extends Error {}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

// ---------- the engine that reads words ----------

interface Line {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  words: { text: string; x0: number; y0: number; x1: number; y1: number }[];
}

async function engine(progress: (part: number) => void, reading: (part: number) => void): Promise<OcrWorker> {
  // A page that was open while a new Bento came out asks for the program of the old one.
  const { createWorker, OEM } = await import('tesseract.js').catch(() => {
    throw new ReadError('Bento has a new version: reload the page, then paste the screenshot again.');
  });
  const at = (path: string) => new URL(path, location.href).href;
  const steps: Record<string, [number, number]> = { 'loading tesseract core': [0, 0.45], 'loading language traineddata': [0.45, 0.9], 'initializing api': [0.9, 1] };
  return createWorker('eng', OEM.LSTM_ONLY, {
    // Not from a blob: a worker of this address sends the sign-in with its requests.
    workerBlobURL: false,
    workerPath: at('/ocr/worker.min.js'),
    corePath: at('/ocr/tesseract-core-simd-lstm.wasm.js'),
    langPath: at('/ocr'),
    gzip: true,
    logger: (m) => {
      const step = steps[m.status];
      if (step) progress(step[0] + (step[1] - step[0]) * (m.progress ?? 0));
      else if (m.status === 'recognizing text') reading(m.progress ?? 0);
    },
  });
}

async function readLines(worker: OcrWorker, canvas: HTMLCanvasElement, psm: string, allow = ''): Promise<Line[]> {
  await worker.setParameters({ tessedit_pageseg_mode: psm as never, tessedit_char_whitelist: allow });
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
  const out: Line[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        const words = line.words.filter((w) => w.text.trim()).map((w) => ({ text: w.text, ...w.bbox }));
        if (words.length) out.push({ text: words.map((w) => w.text).join(' '), ...line.bbox, words });
      }
    }
  }
  return out;
}

// ---------- the pixels to show it ----------

function pixels(bitmap: ImageBitmap): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

/** A part of the screenshot as the engine reads best: dark letters on a light ground, larger.
 *  `cover`: a part to paint over with the ground first (the mark of a repeat). */
function part(img: ImageData, box: Box, scale: number, cover?: Box): HTMLCanvasElement {
  const w = Math.max(1, box.x1 - box.x0);
  const h = Math.max(1, box.y1 - box.y0);
  const gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((box.y0 + y) * img.width + box.x0 + x) * 4;
      gray[y * w + x] = 0.3 * img.data[i] + 0.59 * img.data[i + 1] + 0.11 * img.data[i + 2];
    }
  }
  const sorted = Float32Array.from(gray).sort();
  const ground = sorted[Math.floor(sorted.length / 2)];
  if (cover) {
    for (let y = Math.max(0, cover.y0 - box.y0); y < Math.min(h, cover.y1 - box.y0); y++) for (let x = Math.max(0, cover.x0 - box.x0); x < Math.min(w, cover.x1 - box.x0); x++) gray[y * w + x] = ground;
  }
  // Light letters on a dark ground (the dark look of Teams, a coloured block): the other way round.
  // Then the ground is white and the letters black, whatever colour the block has: the engine
  // reads the whole strip with one threshold.
  const flip = ground < 128;
  const white = flip ? 255 - ground : ground;
  let lo = 255;
  for (const v of gray) lo = Math.min(lo, flip ? 255 - v : v);
  const span = Math.max(1, white - lo);
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const sctx = small.getContext('2d')!;
  const out = sctx.createImageData(w, h);
  for (let p = 0; p < w * h; p++) {
    const g = Math.min(255, Math.max(0, ((flip ? 255 - gray[p] : gray[p]) - lo) * (255 / span)));
    out.data[p * 4] = out.data[p * 4 + 1] = out.data[p * 4 + 2] = g;
    out.data[p * 4 + 3] = 255;
  }
  sctx.putImageData(out, 0, 0);
  const big = document.createElement('canvas');
  big.width = Math.round(w * scale);
  big.height = Math.round(h * scale);
  const ctx = big.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, big.width, big.height);
  return big;
}

/** Parts one under the other on a white page, read in one go. */
function stack(parts: HTMLCanvasElement[], gap: number): { canvas: HTMLCanvasElement; tops: number[] } {
  const width = Math.max(...parts.map((p) => p.width)) + gap * 2;
  const tops: number[] = [];
  let y = gap;
  for (const p of parts) {
    tops.push(y);
    y += p.height + gap;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = y;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, y);
  parts.forEach((p, i) => ctx.drawImage(p, gap, tops[i]));
  return { canvas, tops };
}

// ---------- what the words say ----------

/** The hours at the left: "8", "13", "8 AM", "1 PM", "08:00". */
function hoursOf(lines: Line[]): { hour: number; y: number }[] {
  const out: { hour: number; y: number }[] = [];
  for (const line of lines) {
    const m = line.text.replace(/\s+/g, '').match(/^(\d{1,2})(?::?00)?(am|pm)?$/i);
    if (!m) continue;
    let hour = Number(m[1]);
    const half = m[2]?.toLowerCase();
    if (half === 'pm' && hour < 12) hour += 12;
    if (half === 'am' && hour === 12) hour = 0;
    if (hour > 23) continue;
    out.push({ hour, y: line.y0 });
  }
  return out;
}

/** Minutes from midnight at a height of the screenshot, from the hours at the left and the lines
 *  of the grid (an hour at the left stands under its line). */
function clock(grid: Grid, labels: { hour: number; y: number }[]): ((y: number) => number) | null {
  const pairs: { hour: number; y: number }[] = [];
  for (const l of labels) {
    const line = [...grid.lines].reverse().find((y) => y <= l.y + 3 && l.y - y < grid.hourPx * 0.6);
    if (line !== undefined) pairs.push({ hour: l.hour, y: line });
  }
  if (!pairs.length) return null;
  // The height of an hour: from two hours apart, else from the grid. A misread hour is left out
  // (the most hours agree on where hour 0 would be).
  let px = grid.hourPx;
  const slopes: number[] = [];
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) if (pairs[j].hour !== pairs[i].hour) slopes.push((pairs[j].y - pairs[i].y) / (pairs[j].hour - pairs[i].hour));
  if (slopes.length) {
    slopes.sort((a, b) => a - b);
    const mid = slopes[Math.floor(slopes.length / 2)];
    if (mid > 8) px = mid;
  }
  const zeros = pairs.map((p) => p.y - p.hour * px).sort((a, b) => a - b);
  const zero = zeros[Math.floor(zeros.length / 2)];
  return (y) => ((y - zero) / px) * 60;
}

/** The days of the columns: the numbers and names above them, the month and year of the title. */
function daysOf(grid: Grid, head: Line[], title: Line[], near: string): { first: string; unsure: boolean } {
  const cols = grid.cols.map(() => ({ num: null as number | null, wd: null as number | null }));
  for (const line of head) {
    for (const w of line.words) {
      const c = grid.cols.findIndex((col) => (w.x0 + w.x1) / 2 >= col.x0 && (w.x0 + w.x1) / 2 < col.x1);
      if (c < 0) continue;
      const word = w.text.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (/^\d{1,2}$/.test(word) && +word >= 1 && +word <= 31) cols[c].num = +word;
      const wd = WEEKDAYS.findIndex((d) => word.startsWith(d));
      if (wd >= 0 && word.length >= 3) cols[c].wd = wd;
    }
  }
  const text = title.map((l) => l.text).join(' ').toLowerCase();
  const month = MONTHS.findIndex((m) => new RegExp(`\\b${m}[a-z]*\\b`).test(text));
  const year = Number(text.match(/\b(20\d\d)\b/)?.[1] ?? 0);
  // The day of the first column: the day near the week shown in Bento that fits most of what was read.
  let best = near;
  let bestScore = -1;
  let bestDist = Infinity;
  for (let k = -200; k <= 200; k++) {
    const first = addDays(near, k);
    let score = 0;
    cols.forEach((c, i) => {
      const day = addDays(first, i);
      if (c.num !== null && fromIso(day).getDate() === c.num) score += 2;
      if (c.wd !== null && weekdayOf(day) === c.wd) score += 1;
    });
    const d = fromIso(first);
    if (month >= 0 && d.getMonth() === month) score += 1;
    if (year && d.getFullYear() === year) score += 1;
    if (score > bestScore || (score === bestScore && Math.abs(k) < bestDist)) {
      best = first;
      bestScore = score;
      bestDist = Math.abs(k);
    }
  }
  const read = cols.filter((c) => c.num !== null).length;
  const fits = cols.filter((c, i) => c.num !== null && fromIso(addDays(best, i)).getDate() === c.num).length;
  return { first: best, unsure: read === 0 || fits < read };
}

/** "Project review Microsoft Teams Meeting Team Alpha": the title, and where it is (Teams, and who
 *  set it up). */
export function splitText(raw: string): { title: string; place: string } {
  let text = raw.replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}([]+/u, '').trim();
  // The striped edge of a meeting not answered yet, read as a small letter or a sign before the
  // title ("q | Project review", "i : i Project review"). A title starts with a capital.
  text = text.replace(/^(?:(?:[\p{Ll}]|[^\p{L}\p{N}\s([])\s+)+(?=\p{Lu}|\p{N})/u, '').trim();
  // The mark of a repeat, read as a letter or a sign at the end.
  text = text.replace(/\s+[^\p{L}\p{N}\s]{1,3}$/u, '').trim();
  const m = text.match(/\bMicros\w*\b/i) ?? text.match(/\bTeams Meet\w*/i);
  const clean = (s: string) => s.replace(/^[\s|,;:–-]+|[\s|,;:–-]+$/g, '').trim();
  if (!m || m.index === undefined || m.index === 0) return { title: clean(text), place: '' };
  const title = clean(text.slice(0, m.index));
  // Who set it up, after "Microsoft Teams Meeting" (a letter or two cut off by the edge: none).
  const rest = clean(text.slice(m.index).replace(/^Micros\w*\s*(Teams?\w*\s*(Meet\w*)?)?/i, ''));
  return { title, place: rest.length > 2 ? `Teams · ${rest}` : 'Teams' };
}

/** The tag of a meeting: the tag the last event or task with that name had (Bento learns it when
 *  a tag is set: lib/tagMemory.ts), else a tag whose name is in its title or organizer
 *  ("Team Alpha": Alpha; the deepest wins), else the tag of a nearly same name. */
export function guessTag(tree: TagTree, title: string, place: string): string | null {
  const known = (id: string) => !!tree.get(id);
  const before = suggestTag(title, known, true);
  if (before) return before;
  const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const hay = words(`${title} ${place}`);
  let best: string | null = null;
  let depth = -1;
  for (const t of tree.all) {
    const name = words(t.name);
    if (name.trim().length < 3 || !hay.includes(name)) continue;
    const d = tree.path(t.id).length;
    if (d > depth) {
      best = t.id;
      depth = d;
    }
  }
  return best ?? suggestTag(title, known);
}

/** Read a screenshot of the week of Teams. `near`: the Monday of the week shown in Bento (the
 *  week of the screenshot is the one near it that fits what is written above its columns). */
export async function readTeams(image: Blob, near: string, progress: (part: number) => void): Promise<Reading> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(image);
  } catch {
    throw new ReadError('This image cannot be opened.');
  }
  const img = pixels(bitmap);
  bitmap.close();
  progress(0.04);
  const grid = analyzeGrid(img);
  if (!grid || !grid.cols.length) throw new ReadError('No week of Teams found in this image.');
  progress(0.08);

  /** The part of the bar the words that are being read fill. */
  let span: [number, number] = [0.38, 0.4];
  const worker = await engine(
    (p) => progress(0.08 + p * 0.3),
    (p) => progress(span[0] + (span[1] - span[0]) * p),
  );
  try {
    // Text of about 40 pixels a line reads best.
    const scale = Math.min(4, Math.max(1, 200 / grid.hourPx));
    const hourLines = await readLines(worker, part(img, { ...grid.gutter, x0: grid.gutter.x0 + 2 }, scale), '11', '0123456789:APMapm');
    const labels = hoursOf(hourLines.map((l) => ({ ...l, y0: grid.gutter.y0 + l.y0 / scale })));
    const minuteAt = clock(grid, labels);
    if (!minuteAt) throw new ReadError('The hours at the left of the screenshot cannot be read.');
    progress(0.45);
    const head = await readLines(worker, part(img, grid.head, scale), '11');
    const title = grid.title ? await readLines(worker, part(img, grid.title, scale), '11') : [];
    const dayInfo = daysOf(
      grid,
      head.map((l) => ({ ...l, words: l.words.map((w) => ({ ...w, x0: grid.head.x0 + w.x0 / scale, x1: grid.head.x0 + w.x1 / scale })) })),
      title,
      near,
    );
    progress(0.52);
    span = [0.52, 0.99];

    // The blocks, one under the other: their text, without the stripe at their left and the
    // mark of a repeat at their right.
    const all = [...grid.allDayBlocks.map((b) => ({ b, allDay: true })), ...grid.blocks.map((b) => ({ b, allDay: false }))];
    const mark = Math.round(grid.hourPx * 0.27);
    const parts = all.map(({ b, allDay }) => {
      // (An all-day bar starts with a little square.)
      const box = { x0: allDay ? b.x0 + Math.max(4, Math.round(grid.hourPx / 6)) : textLeft(img, b, grid.hourPx), y0: b.y0 + 1, x1: b.x1 - 1, y1: b.y1 - 1 };
      return part(img, box, scale, { x0: b.x1 - mark, y0: b.y0, x1: b.x1, y1: b.y1 });
    });
    const texts = all.map(() => [] as string[]);
    if (parts.length) {
      const gap = Math.round(14 * scale);
      const { canvas, tops } = stack(parts, gap);
      for (const line of await readLines(worker, canvas, '6')) {
        const mid = (line.y0 + line.y1) / 2;
        const i = tops.findIndex((top, k) => mid >= top - gap / 2 && mid < top + parts[k].height + gap / 2);
        if (i >= 0) texts[i].push(line.text);
      }
    }
    progress(0.99);
    /** The time picked in Teams (a lavender block without words) is no meeting. */
    const picked = (fill: [number, number, number], text: string) => !text.trim() && fill[2] > 180 && fill[2] - fill[0] > 70 && fill[2] - fill[1] > 60;
    const found: Found[] = all.flatMap(({ b, allDay }, i) => {
      if (picked(b.fill, texts[i].join(' '))) return [];
      const { title: name, place } = splitText(texts[i].join(' '));
      const times = allDay ? null : blockTimes(b, minuteAt, grid.hourPx);
      return [
        {
          key: `${i}`,
          col: b.col,
          colEnd: b.colEnd,
          start: times?.start ?? null,
          end: times?.end ?? null,
          title: name,
          place,
          // The category of Teams, else what the same (or a nearly same) meeting had in Bento.
          role: roleOfFill(b.fill, Math.max(...grid.ground)) ?? suggestRole(name),
        },
      ];
    });
    const view: View = { cols: grid.cols.length, from: Math.round(minuteAt(grid.body.y0)), to: Math.round(minuteAt(grid.body.y1)), allDay: !!grid.allDay };
    return { first: dayInfo.first, unsure: dayInfo.unsure, found: found.sort((a, b) => a.col - b.col || (a.start ?? -1) - (b.start ?? -1)), view };
  } finally {
    void worker.terminate();
  }
}

// ---------- the same week again (1.33) ----------

/** A meeting of Teams that was deleted in Bento: not added again unless asked. */
export interface Dropped {
  day: string;
  start: number | null;
  title: string;
}

/** new: not in the calendar; there: in it already; move: in it at another time (moved in Teams);
 *  dropped: deleted in Bento before. */
export type Kind = 'new' | 'there' | 'move' | 'dropped';

export interface Plan {
  /** For each meeting that was read: what it is to the calendar, and its event there. */
  rows: Map<string, { kind: Kind; event?: CalEvent }>;
  /** Events from Teams where the screenshot shows the calendar, that are not in it any more. */
  gone: CalEvent[];
}

/** Times read from the pixels are this near (minutes). */
const TIME = 10;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Two titles of one meeting: the same but for a few letters read wrong, or one cut off at the
 *  edge of its block ("Project rev", "Project review"). */
export function sameTitle(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const near = (p: string, q: string) => 1 - distance(p, q) / Math.max(p.length, q.length) >= 0.85;
  if (near(x, y)) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 8 && near(short, long.slice(0, short.length));
}

/** What a screenshot of a week means for the calendar. `found`: the meetings read, `first`: the
 *  day of its first column, `events`: the events of Bento of that week, `dropped`: the meetings of
 *  Teams deleted in Bento that week. */
export function planImport(found: Found[], first: string, view: View, events: CalEvent[], dropped: Dropped[]): Plan {
  const own = events.filter((e) => !e.source);
  const near = (a: number | null, b: number | null) => (a === null ? b === null : b !== null && Math.abs(a - b) <= TIME);
  /** An event that came from Teams and can be moved or removed (one that repeats was made so in Bento). */
  const fromTeams = (e: CalEvent) => e.origin === 'teams' && e.repeat === 'none';
  /** What is matched already: an event on a day (1.81: an event that repeats is there on each of
   *  its days; until then it counted on one day only, and the others were added again). */
  const used = new Set<string>();
  const at = (e: CalEvent, day: string) => `${e.id}@${day}`;
  const rows: Plan['rows'] = new Map();
  // The same meeting at the same time: in the calendar already, from Teams or made in Bento.
  for (const f of found) {
    const day = addDays(first, f.col);
    const ev = own.find((e) => !used.has(at(e, day)) && occursOn(e, day) && near(e.start, f.start) && sameTitle(e.title, f.title));
    if (!ev) continue;
    used.add(at(ev, day));
    // A meeting of Teams that is longer or shorter now.
    const longer = f.start !== null && fromTeams(ev) && !near(ev.end, f.end);
    rows.set(f.key, { kind: longer ? 'move' : 'there', event: ev });
  }
  // The same meeting on its day at another time: moved in Teams.
  for (const f of found) {
    if (rows.has(f.key) || f.start === null) continue;
    const day = addDays(first, f.col);
    const list = own.filter((e) => !used.has(at(e, day)) && fromTeams(e) && e.day === day && e.start !== null && sameTitle(e.title, f.title));
    if (list.length !== 1) continue;
    used.add(at(list[0], day));
    rows.set(f.key, { kind: 'move', event: list[0] });
  }
  // The rest is new, or was deleted in Bento before.
  for (const f of found) {
    if (rows.has(f.key)) continue;
    const day = addDays(first, f.col);
    rows.set(f.key, { kind: dropped.some((d) => d.day === day && near(d.start, f.start) && sameTitle(d.title, f.title)) ? 'dropped' : 'new' });
  }
  // Not in Teams any more: only what the screenshot shows whole (its days, and its hours).
  const last = addDays(first, view.cols - 1);
  const gone = own.filter((e) => !used.has(at(e, e.day)) && fromTeams(e) && e.day >= first && e.day <= last && (e.start === null ? view.allDay : e.start >= view.from - TIME && (e.end ?? e.start + 30) <= view.to + TIME));
  return { rows, gone };
}
