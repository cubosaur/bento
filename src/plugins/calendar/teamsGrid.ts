/* Reading a screenshot of the week of Microsoft Teams (version 1.24), part one: where things are.
 *
 * Only the pixels: the lines of the grid, the columns of the days, the bands at the top (the
 * days, the all-day events) and the blocks of the meetings with their colour. The words (the
 * hours at the left, the days, the titles) are read by teamsImport.ts. Nothing here leaves
 * the device. Made for the dark look of Teams; the light look should work as well, as long as
 * the blocks differ from the ground of the grid. A day that Teams tints (a day off: purple in the
 * dark look) has a ground of its own.
 */

export interface Img {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface Box {
  x0: number;
  y0: number;
  /** Exclusive. */
  x1: number;
  y1: number;
}

export interface Block extends Box {
  /** The first and the last day column it covers (an all-day event can span days). */
  col: number;
  colEnd: number;
  /** The colour of its ground, [r, g, b]. */
  fill: [number, number, number];
}

export interface Grid {
  /** The day columns, left to right. */
  cols: { x0: number; x1: number }[];
  /** Above the grid: the title bar of Teams ("23–29 November, 2026"), when it is there. */
  title: Box | null;
  /** The band with the day numbers and names. */
  head: Box;
  /** The band of the all-day events, when Teams shows one. */
  allDay: Box | null;
  /** The grid of hours, and the hour labels at its left. */
  body: Box;
  gutter: Box;
  /** The lines of the whole hours: y of the first, and the height of an hour. */
  hourY: number;
  hourPx: number;
  /** The colour of the ground of the grid. */
  ground: [number, number, number];
  /** The lines across the grid of hours (y), to put the hours at the left on. */
  lines: number[];
  blocks: Block[];
  allDayBlocks: Block[];
}

/** Under this difference (the largest of r, g, b) a pixel is the ground. */
const NEAR = 10;
/** Under this difference a colour can be the ground of a day: the tint of a day off. */
const TINT = 32;

export function analyzeGrid(img: Img): Grid | null {
  const { width: W, height: H, data } = img;
  if (W < 300 || H < 200) return null;

  // ---------- the ground: the colour most pixels have ----------
  const counts = new Map<number, number>();
  for (let y = 0; y < H; y += 2) {
    for (let x = 0; x < W; x += 2) {
      const i = (y * W + x) * 4;
      const key = ((data[i] >> 2) << 12) | ((data[i + 1] >> 2) << 6) | (data[i + 2] >> 2);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  let bgKey = 0;
  let best = -1;
  for (const [key, n] of counts) if (n > best) [bgKey, best] = [key, n];
  const bg = colourOf(bgKey);
  /** The pixel at `i` (of `data`) is of the colour `c`. */
  const like = (i: number, c: number[]) => Math.max(Math.abs(data[i] - c[0]), Math.abs(data[i + 1] - c[1]), Math.abs(data[i + 2] - c[2])) <= NEAR;

  const ground = new Uint8Array(W * H);
  for (let p = 0, i = 0; p < W * H; p++, i += 4) ground[p] = like(i, bg) ? 1 : 0;
  const isGround = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || ground[y * W + x] === 1;

  // ---------- the colour each column of pixels has most ----------
  // A day can have a ground of its own: Teams tints a day off (purple in the dark look). With
  // only the ground of the whole screenshot, the lines at the sides of a tinted day were no lines,
  // and neither that day nor the one before it was read.
  const upKey = new Int32Array(W);
  {
    const keys = new Int32Array(Math.ceil(H / 2));
    for (let x = 0; x < W; x++) {
      let n = 0;
      for (let y = 0; y < H; y += 2) keys[n++] = keyAt(data, (y * W + x) * 4);
      const sorted = keys.subarray(0, n).sort();
      let most = 0;
      for (let a = 0; a < n; ) {
        let b = a;
        while (b < n && sorted[b] === sorted[a]) b++;
        if (b - a > most) [most, upKey[x]] = [b - a, sorted[a]];
        a = b;
      }
    }
  }
  /** A colour near the ground (not as near as NEAR): a tint of it, or the ground itself. */
  const tint = (key: number) => {
    const c = colourOf(key);
    return Math.max(...c.map((v, i) => Math.abs(v - bg[i]))) <= TINT ? c : null;
  };
  /** The ground of each column of pixels: its own colour when that is a tint of the ground. */
  const up = Array.from(upKey, (k) => tint(k) ?? bg);

  /** A pixel of a thin upright line: not the colour of either side, and each side its ground. */
  const upright = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return !like(i, up[x - 3]) && !like(i, up[x + 3]) && like(i - 12, up[x - 3]) && like(i + 12, up[x + 3]);
  };

  // ---------- the lines between the days: thin, from top to bottom ----------
  const vScore = new Float32Array(W);
  for (let x = 3; x < W - 3; x++) {
    let n = 0;
    for (let y = 0; y < H; y++) if (upright(x, y)) n++;
    vScore[x] = n / H;
  }
  const seps = peaks(vScore, 0.35);
  if (seps.length < 3) return null;
  // Columns between two lines; the days are the wide ones of about the same width.
  const spans = seps.slice(1).map((x, i) => ({ x0: seps[i] + 1, x1: x }));
  const widths = spans.map((s) => s.x1 - s.x0).sort((a, b) => a - b);
  const typical = widths[Math.floor(widths.length / 2)];
  const cols = spans.filter((s) => s.x1 - s.x0 > typical * 0.7 && s.x1 - s.x0 < typical * 1.3);
  if (!cols.length) return null;
  const left = cols[0].x0;
  const right = cols[cols.length - 1].x1;

  // Where the lines between the days start: the top of the grid (the middle of them: the line
  // at the edge of the window may run higher).
  const starts: number[] = [];
  for (const s of seps.filter((x) => x >= left - 2 && x <= right + 2)) {
    for (let y = 0; y < H; y++) {
      if (upright(s, y)) {
        // A run of the line, not one pixel of text.
        let run = 0;
        while (y + run < H && !like(((y + run) * W + s) * 4, up[s - 3]) && !like(((y + run) * W + s) * 4, up[s + 3])) run++;
        if (run > 12) {
          starts.push(y);
          break;
        }
      }
    }
  }
  if (!starts.length) return null;
  const gridTop = starts.sort((a, b) => a - b)[Math.floor(starts.length / 2)];
  if (gridTop >= H - 50) return null;

  // The ground of a tinted day is its tint, and only that: an event there in the grey of the ground
  // of the others is no ground. The tint is what the free strip at the right of the day has most
  // (Teams leaves it free, as Bento does).
  for (const c of cols) {
    const count = new Map<number, number>();
    for (let x = Math.max(c.x0, c.x1 - 12); x < c.x1 - 2; x++) count.set(upKey[x], (count.get(upKey[x]) ?? 0) + 1);
    let key = bgKey;
    let most = 0;
    for (const [k, n] of count) if (n > most) [key, most] = [k, n];
    const own = tint(key);
    if (!own || Math.max(...own.map((v, i) => Math.abs(v - bg[i]))) <= NEAR) continue;
    for (let y = gridTop; y < H; y++) for (let x = c.x0; x < c.x1; x++) ground[y * W + x] = like((y * W + x) * 4, own) ? 1 : 0;
  }

  // ---------- the lines across: under the head, under the all-day band, the hours ----------
  const daysWidth = cols.reduce((n, c) => n + c.x1 - c.x0, 0);
  const hScore = new Float32Array(H);
  for (let y = gridTop + 3; y < H - 3; y++) {
    let n = 0;
    for (const c of cols) for (let x = c.x0; x < c.x1; x++) if (!ground[y * W + x] && isGround(x, y - 3) && isGround(x, y + 3)) n++;
    hScore[y] = n / daysWidth;
  }
  // (The line at the top of the head is not one of them.)
  const lines = peaks(hScore, 0.14).filter((y) => y > gridTop + 6);
  if (lines.length < 3) return null;
  // The hours: the longest chain of lines at the same distance.
  let chain: number[] = [];
  let hourPx = 0;
  for (let a = 0; a < lines.length; a++) {
    for (let b = a + 1; b < lines.length; b++) {
      const step = lines[b] - lines[a];
      if (step < 24) continue;
      const hits = [lines[a]];
      for (let k = 1; ; k++) {
        const want = lines[a] + k * step;
        if (want > H) break;
        const hit = lines.find((y) => Math.abs(y - want) <= 2.5);
        if (hit !== undefined) hits.push(hit);
      }
      // Ties: the smaller step (a line hidden under blocks does not double the hour).
      if (hits.length > chain.length || (hits.length === chain.length && step < hourPx)) {
        chain = hits;
        hourPx = step;
      }
    }
  }
  if (chain.length < 2) return null;
  // Fit the chain: y = hourY + k * hourPx.
  const k0 = chain.map((y) => Math.round((y - chain[0]) / hourPx));
  const mk = k0.reduce((a, b) => a + b, 0) / k0.length;
  const my = chain.reduce((a, b) => a + b, 0) / chain.length;
  let sxy = 0;
  let sxx = 0;
  chain.forEach((y, i) => {
    sxy += (k0[i] - mk) * (y - my);
    sxx += (k0[i] - mk) ** 2;
  });
  if (sxx > 0) hourPx = sxy / sxx;
  let hourY = my - mk * hourPx;
  // The half hours have lines too, lighter (dotted): when every other line of the chain is
  // stronger, those are the hours. (The hours at the left settle it: teamsImport.ts.)
  const strength = [0, 0];
  const number = [0, 0];
  chain.forEach((y, i) => {
    strength[k0[i] % 2] += hScore[y];
    number[k0[i] % 2]++;
  });
  const even = strength[0] / Math.max(1, number[0]);
  const odd = strength[1] / Math.max(1, number[1]);
  if (Math.max(even, odd) > 1.4 * Math.min(even, odd)) {
    hourY += odd > even ? hourPx : 0;
    hourPx *= 2;
  }
  // The first line under the top is the bottom of the head; the next one, not far under it, the
  // bottom of the band of all-day events.
  const headBottom = lines[0];
  const next = lines.find((y) => y > headBottom + 6);
  const bandBottom = next !== undefined && next - headBottom <= hourPx * 1.1 ? next : null;
  // Those lines can be thick (the one under the all-day band is four pixels): the band and the
  // body start where a line ends. (A row of a line kept in the band joined everything in it to one
  // part, and its all-day events were not read.)
  const across = (y: number) => {
    let n = 0;
    for (const c of cols) for (let x = c.x0; x < c.x1; x++) if (!ground[y * W + x]) n++;
    return n >= daysWidth * 0.9;
  };
  const edge = (y: number, step: 1 | -1) => {
    let e = y;
    while (Math.abs(e + step - y) <= 4 && e + step > gridTop && e + step < H && across(e + step)) e += step;
    return e;
  };
  const head: Box = { x0: left, y0: gridTop, x1: right, y1: headBottom };
  const allDay: Box | null =
    bandBottom !== null && bandBottom - headBottom > 8 ? { x0: left, y0: Math.max(headBottom + 2, edge(headBottom, 1) + 1), x1: right, y1: Math.min(bandBottom - 1, edge(bandBottom, -1)) } : null;
  const bodyTop = Math.max((bandBottom ?? headBottom) + 2, edge(bandBottom ?? headBottom, 1) + 1);
  const body: Box = { x0: left, y0: bodyTop, x1: right, y1: H };
  const gutter: Box = { x0: Math.max(0, seps.filter((x) => x < left - 2).pop() ?? 0), y0: bodyTop, x1: left - 1, y1: H };
  const title: Box | null = gridTop > 14 ? { x0: 0, y0: 0, x1: W, y1: gridTop } : null;

  // ---------- the blocks ----------
  /** A pixel of a block: not the ground, and not a thin line of the grid. */
  const solid = (x: number, y: number) => {
    if (ground[y * W + x]) return false;
    if (isGround(x, y - 3) && isGround(x, y + 3)) return false;
    if (isGround(x - 3, y) && isGround(x + 3, y)) return false;
    return true;
  };
  const blocks: Block[] = [];
  for (let c = 0; c < cols.length; c++) {
    const box = { x0: cols[c].x0 + 2, y0: body.y0 + 1, x1: cols[c].x1 - 1, y1: body.y1 };
    for (const b of components(box, solid)) {
      if (b.x1 - b.x0 < 18 || b.y1 - b.y0 < Math.max(9, hourPx / 8)) continue;
      blocks.push({ ...b, col: c, colEnd: c, fill: fillOf(img, b) });
    }
  }
  const allDayBlocks: Block[] = [];
  if (allDay) {
    for (const b of components({ x0: left, y0: allDay.y0, x1: right, y1: allDay.y1 }, solid)) {
      if (b.x1 - b.x0 < 18 || b.y1 - b.y0 < 8) continue;
      const colAt = (x: number) => cols.findIndex((c) => x >= c.x0 - 2 && x < c.x1 + 2);
      const col = colAt(b.x0 + 4);
      const colEnd = colAt(b.x1 - 5);
      if (col < 0 || colEnd < 0) continue;
      allDayBlocks.push({ ...b, col, colEnd, fill: fillOf(img, b) });
    }
  }
  return {
    cols,
    title,
    head,
    allDay,
    body,
    gutter,
    hourY,
    hourPx,
    ground: bg as [number, number, number],
    lines: lines.filter((y) => y >= bodyTop - 3),
    blocks: joinSide(splitByFill(img, blocks, Math.max(10, Math.round(hourPx * 0.18)))),
    allDayBlocks: joinAcross(allDayBlocks),
  };
}

/** A colour to a quarter of its steps, as one number; and back (the middle of its quarter). */
const keyAt = (data: Img['data'], i: number) => ((data[i] >> 2) << 12) | ((data[i + 1] >> 2) << 6) | (data[i + 2] >> 2);
const colourOf = (key: number): [number, number, number] => [((key >> 12) & 63) * 4 + 2, ((key >> 6) & 63) * 4 + 2, (key & 63) * 4 + 2];

const far = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) > 40;

/** Two meetings right under each other, of other colours (a category has no gap under it):
 *  cut where the colour of the rows changes. */
function splitByFill(img: Img, list: Block[], least: number): Block[] {
  const out: Block[] = [];
  for (const b of list) {
    const rows: [number, number, number][] = [];
    for (let y = b.y0; y < b.y1; y++) rows.push(fillOf(img, { x0: b.x0, y0: y - 1, x1: b.x1, y1: y + 2 }));
    const at = (y: number) => rows[Math.min(rows.length - 1, Math.max(0, y - b.y0))];
    let from = b.y0;
    for (let y = b.y0 + least; y <= b.y1 - least; y++) {
      const above = at(y - 4);
      const below = at(y + 4);
      // The colour above and under stays for a few rows (not a line of text), and the line of
      // the hour between them is no colour of its own.
      if (far(above, below) && !far(above, at(y - 8)) && !far(below, at(y + 8)) && y - from >= least) {
        out.push({ ...b, y0: from, y1: y, fill: fillOf(img, { ...b, y0: from, y1: y }) });
        from = y + 1;
        y += least;
      }
    }
    out.push(from === b.y0 ? b : { ...b, y0: from, fill: fillOf(img, { ...b, y0: from }) });
  }
  return out;
}

/** A block cut in two from left to right (the mark of a repeat at its end has its own ground):
 *  the parts on the same rows, next to each other, are one. */
function joinSide(list: Block[]): Block[] {
  const out = [...list].sort((a, b) => a.col - b.col || a.y0 - b.y0 || a.x0 - b.x0);
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i];
      const b = out[j];
      if (a.col !== b.col || Math.abs(a.y0 - b.y0) > 2 || Math.abs(a.y1 - b.y1) > 2) continue;
      const gap = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);
      if (gap > 6) continue;
      const wide = a.x1 - a.x0 >= b.x1 - b.x0 ? a : b;
      out[i] = { ...a, x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), fill: wide.fill };
      out.splice(j, 1);
      j = i;
    }
  }
  return out;
}

/** An all-day event over several days is cut by the lines between the days: join the parts. */
function joinAcross(list: Block[]): Block[] {
  const out = [...list].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i];
      const b = out[j];
      if (Math.abs(a.y0 - b.y0) > 2 || Math.abs(a.y1 - b.y1) > 2 || b.x0 - a.x1 > 8 || b.x0 < a.x0 || far(a.fill, b.fill)) continue;
      out[i] = { ...a, x1: b.x1, colEnd: b.colEnd, y1: Math.max(a.y1, b.y1) };
      out.splice(j, 1);
      j = i;
    }
  }
  return out;
}

/** The tops of the runs of a profile over `min` (the middle of each run). */
function peaks(score: Float32Array, min: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < score.length; i++) {
    if (score[i] < min) continue;
    let j = i;
    let top = i;
    while (j + 1 < score.length && score[j + 1] >= min) {
      j++;
      if (score[j] > score[top]) top = j;
    }
    out.push(top);
    i = j;
  }
  return out;
}

/** The boxes of the connected parts of `on` inside `box`. */
function components(box: Box, on: (x: number, y: number) => boolean): Box[] {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (w <= 0 || h <= 0) return [];
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = on(box.x0 + x, box.y0 + y) ? 1 : 0;
  const seen = new Uint8Array(w * h);
  const out: Box[] = [];
  const stack: number[] = [];
  for (let p = 0; p < w * h; p++) {
    if (!mask[p] || seen[p]) continue;
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    let size = 0;
    stack.push(p);
    seen[p] = 1;
    while (stack.length) {
      const q = stack.pop()!;
      const x = q % w;
      const y = (q - x) / w;
      size++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && mask[q - 1] && !seen[q - 1]) (seen[q - 1] = 1), stack.push(q - 1);
      if (x < w - 1 && mask[q + 1] && !seen[q + 1]) (seen[q + 1] = 1), stack.push(q + 1);
      if (y > 0 && mask[q - w] && !seen[q - w]) (seen[q - w] = 1), stack.push(q - w);
      if (y < h - 1 && mask[q + w] && !seen[q + w]) (seen[q + w] = 1), stack.push(q + w);
    }
    // A block is mostly filled; a few letters or a stray line are not.
    if (size < (x1 - x0 + 1) * (y1 - y0 + 1) * 0.5) continue;
    out.push({ x0: box.x0 + x0, y0: box.y0 + y0, x1: box.x0 + x1 + 1, y1: box.y0 + y1 + 1 });
  }
  return out;
}

/** The colour most of a block has (its ground, not its text). */
function fillOf(img: Img, b: Box): [number, number, number] {
  const counts = new Map<number, number>();
  for (let y = b.y0 + 1; y < b.y1 - 1; y++) {
    for (let x = b.x0 + 4; x < b.x1 - 1; x++) {
      const i = (y * img.width + x) * 4;
      const key = ((img.data[i] >> 3) << 10) | ((img.data[i + 1] >> 3) << 5) | (img.data[i + 2] >> 3);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  let key = 0;
  let best = -1;
  for (const [k, n] of counts) if (n > best) [key, best] = [k, n];
  return [((key >> 10) & 31) * 8 + 4, ((key >> 5) & 31) * 8 + 4, (key & 31) * 8 + 4];
}

/** Where the text of a block can start: right of the stripe at its left edge (its own colour, or
 *  stripes when the meeting is not answered yet), where the columns of pixels are its fill. The
 *  stripe is about a tenth of an hour wide; a smaller fixed part of that
 *  left its end to be read as a letter ("H Project review"). */
export function textLeft(img: Img, b: Block, hourPx: number): number {
  const least = b.x0 + Math.max(4, Math.round(hourPx / 20));
  const y0 = b.y0 + 2;
  const y1 = b.y1 - 2;
  if (y1 - y0 < 4) return least;
  /** Most of the column is the fill (not all: the frame of a meeting picked in Teams runs along
   *  its top and bottom). */
  const fill = (x: number) => {
    let n = 0;
    for (let y = y0; y < y1; y++) {
      const i = (y * img.width + x) * 4;
      if (Math.max(Math.abs(img.data[i] - b.fill[0]), Math.abs(img.data[i + 1] - b.fill[1]), Math.abs(img.data[i + 2] - b.fill[2])) <= 24) n++;
    }
    // 70 in 100: a meeting inside a time picked in Teams (the light look) has the
    // purple of that time over and under it, and its columns were 79 in 100 the fill: the stripe
    // was read as a "1". The stripe itself is at most 41 in 100.
    return n >= (y1 - y0) * 0.7;
  };
  // Three columns of the fill in a row (a stripe can have a dark edge); not as far as the text,
  // which starts about a sixth of an hour in.
  for (let x = b.x0 + 2; x <= b.x0 + hourPx / 8 && x + 2 < b.x1; x++) if (fill(x) && fill(x + 1) && fill(x + 2)) return Math.max(least, x);
  return least;
}

/** The start and the end of a block, in minutes from midnight (to five minutes): a block of
 *  Teams starts a little under the line of its time (one with a category a little over it). */
export function blockTimes(b: Box, minuteAt: (y: number) => number, hourPx: number): { start: number; end: number } {
  const pad = hourPx / 80;
  const five = (m: number) => Math.min(1440, Math.max(0, Math.round(m / 5) * 5));
  const start = five(minuteAt(b.y0 - pad));
  return { start, end: Math.max(start + 5, five(minuteAt(b.y1 + pad))) };
}

/** The participation the colour of a Teams category stands for: red Hosting,
 *  orange Active, green Passive, grey Ignore. Null: no category. The light
 *  look of Teams draws the categories pale: Hosting 244,180,188, Active
 *  252,228,180, Passive 172,228,172, with a share of colour of a quarter. A meeting not answered
 *  yet is paler still (212,244,212, an eighth) and has no participation, as its dark green
 *  (12,52,4) has none on the dark look: its name keeps what it had. */
export function roleOfFill([r, g, b]: [number, number, number], ground: number): 'host' | 'active' | 'passive' | 'ignore' | null {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max ? (max - min) / max : 0;
  const light = ground > 160;
  if (light ? sat < 0.2 : sat < 0.35 || max < 60) {
    // Grey: the "Ignore" category is a lighter grey than a block without a category.
    return max > ground + 30 ? 'ignore' : null;
  }
  let hue = 0;
  const d = max - min;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue < 18 || hue >= 330) return 'host';
  if (hue < 70) return 'active';
  if (hue < 170) return 'passive';
  return null;
}
