// Bento with a made-up person in it (scripts/demo-data.mjs): to try everything, and for the pictures
// of the documentation.
//
//   npm run demo                    fill an empty local Bento and start it (http://localhost:8791)
//   npm run demo -- --port 8792     on another port
//   npm run demo -- --keep          start it as it was left, with what was changed in it
//   npm run demo -- --fill          only fill it
//   npm run demo -- --day 2026-10-14 --state .wrangler/pictures
//                                   as if that was today, in a place of its own (scripts/pictures.mjs)
//
// It has a database and pictures of its own (.wrangler/demo): what `npm run dev` shows stays as it
// is. It never talks to Cloudflare or Garmin. Not in it: an event of a Google calendar (Bento
// would have to ask Google), and a PIN (the locks are off, so that everything shows).

import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { generateNKeysBetween } from 'fractional-indexing';
import { createServer } from 'vite';
import { getPlatformProxy } from 'wrangler';
import { demo, isoOf, PICTURE_SIZE, PICTURES } from './demo-data.mjs';

const args = process.argv.slice(2);
const has = (name) => args.includes(name);
const given = (name, other) => (has(name) ? args[args.indexOf(name) + 1] : other);
const port = given('--port', '8791');
const STATE = given('--state', '.wrangler/demo');
/** The day the person of the demo lives in, and the minute of it. */
const DAY = given('--day', isoOf(new Date()));
const MINUTE = has('--day') ? 10 * 60 + 40 : new Date().getHours() * 60 + new Date().getMinutes();
const WRANGLER = 'node_modules/wrangler/bin/wrangler.js';

if (!has('--keep') || !existsSync(STATE)) await fill();
if (!has('--fill')) {
  // (An address where nothing answers stands in for Garmin.)
  const dev = spawn(process.execPath, [WRANGLER, 'dev', '--persist-to', STATE, '--port', port, '--var', 'DEV_ACCESS_BYPASS:local-only', '--var', 'GARMIN_HOST:http://127.0.0.1:9'], { stdio: 'inherit' });
  dev.on('exit', (code) => process.exit(code ?? 0));
}

async function fill() {
  rmSync(STATE, { recursive: true, force: true });
  // The tables are made by wrangler, and the pictures are drawn meanwhile.
  const made = new Promise((done) => {
    const run = spawn(process.execPath, [WRANGLER, 'd1', 'migrations', 'apply', 'bento', '--local', '--persist-to', STATE], { env: { ...process.env, CI: '1' } });
    let said = '';
    run.stdout.on('data', (b) => (said += b));
    run.stderr.on('data', (b) => (said += b));
    run.on('exit', (code) => done({ code, said }));
  });
  const pictures = Object.entries(PICTURES).flatMap(([look, id]) => {
    const big = landscape(look, PICTURE_SIZE.w, PICTURE_SIZE.h);
    return [['', PICTURE_SIZE.w], ['-m', 1024], ['-s', 240]].map(([end, side]) => [`img/${id}${end}`, png(side === big.w ? big : smaller(big, side))]);
  });
  const { code, said } = await made;
  if (code !== 0) {
    console.error(said);
    process.exit(1);
  }
  const { env, dispose } = await getPlatformProxy({ persist: { path: `${STATE}/v3` } });
  // The card and the words of a canvas are made by the code of the page.
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  try {
    const { coverOf, wordsOf } = await vite.ssrLoadModule('/src/plugins/canvas/coverData.ts');
    const d = demo(DAY, MINUTE, (n) => generateNKeysBetween(null, null, n));
    const now = has('--day') ? `${DAY}T10:00:00.000Z` : new Date().toISOString();
    const stamp = (day) => `${day}T09:00:00.000Z`;

    /** Rows into a table, many in one statement (as JSON, since a statement takes only 100 values). */
    const insert = async (table, rows) => {
      if (!rows.length) return;
      const cols = Object.keys(rows[0]);
      const sql = `INSERT INTO ${table} (${cols.join(', ')}) SELECT ${cols.map((c) => `json_extract(value, '$.${c}')`).join(', ')} FROM json_each(?)`;
      const parts = [];
      for (let i = 0; i < rows.length; i += 200) parts.push(env.DB.prepare(sql).bind(JSON.stringify(rows.slice(i, i + 200))));
      await env.DB.batch(parts);
    };
    const dated = (rows, day = (r) => r.day) => rows.map((r) => ({ ...r, created_at: stamp(day(r)), updated_at: stamp(day(r)) }));

    await env.DB.prepare('DELETE FROM tags').run();
    await insert('tags', d.tags.map((t) => ({ ...t, created_at: now, updated_at: now })));
    await insert('series', d.series.map((s) => ({ ...s, created_at: now, updated_at: now })));
    await insert('items', dated(d.items));
    await insert('events', dated(d.events));
    await insert('notes', dated(d.notes));
    await insert('week_pages', d.weekPages.map((w) => ({ ...w, revision: 1, updated_at: now })));
    await insert('journal', dated(d.journal));
    await insert('cycle_days', d.cycle.map((c) => ({ ...c, updated_at: now })));
    await insert('routines', d.consistency.routines.map((r) => ({ ...r, created_at: now, updated_at: now })));
    await insert('routine_marks', d.consistency.marks.map((m) => ({ ...m, updated_at: now })));
    // (Read after the day was over, for the server: else it asks Garmin for the curves again.)
    await insert('fitness_days', d.fitness.days.map((f) => ({ ...f, updated_at: new Date().toISOString() })));
    await insert('fitness_activities', d.fitness.activities.map((f) => ({ ...f, updated_at: now })));
    await insert('canvas_groups', d.canvas.groups.map((g) => ({ ...g, created_at: now, updated_at: now })));
    await insert('canvases', d.canvas.boards.map((b) => ({ id: b.id, name: b.name, group_id: b.group_id, tag_id: b.tag_id, locked: 0, cover: JSON.stringify(coverOf(b.els)), words: wordsOf(b.els), rev: 1, created_at: stamp(b.day), changed_at: stamp(b.day), updated_at: stamp(b.day) })));
    await insert('canvas_items', d.canvas.boards.flatMap((b) => b.els.map((el) => ({ canvas_id: b.id, id: el.id, body: JSON.stringify(el), rev: 1, deleted: 0, updated_at: stamp(b.day) }))));
    await insert('canvas_tray', d.canvas.tray.map((t) => ({ id: t.id, kind: t.kind, body: JSON.stringify(t.body), device: t.device, created_at: now })));
    await env.DB.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind('fitness', JSON.stringify(d.fitness.meta)).run();

    await Promise.all(pictures.map(([key, bytes]) => env.MEDIA.put(key, bytes, { httpMetadata: { contentType: 'image/png' } })));
    console.log(`The demo is filled: ${d.items.length} tasks, ${d.events.length} events, ${d.notes.length} notes, ${d.journal.length} days of the journal, ${d.fitness.activities.length} activities, ${d.canvas.boards.length} canvases.`);
  } finally {
    await vite.close();
    await dispose();
  }
}

// ---------- the pictures: hills under a sky, drawn here, so there is no photo of anyone or anywhere ----------

function landscape(look, w, height) {
  const LOOKS = {
    lake: { sky: [[120, 170, 214], [226, 222, 205]], sun: [0.72, 0.3, 46, [255, 244, 214]], hills: [[128, 152, 170], [88, 122, 132], [48, 86, 88]], water: [[150, 184, 204], [64, 110, 130]], seed: 3 },
    dusk: { sky: [[70, 62, 116], [246, 158, 110]], sun: [0.34, 0.5, 54, [255, 214, 150]], hills: [[150, 96, 116], [98, 64, 96], [46, 36, 64]], water: [[214, 136, 116], [70, 54, 92]], seed: 17 },
    forest: { sky: [[186, 208, 204], [232, 236, 220]], sun: [0.5, 0.22, 34, [255, 255, 240]], hills: [[132, 164, 146], [84, 126, 104], [40, 82, 64], [22, 54, 44]], seed: 29, trees: true },
    night: { sky: [[14, 20, 44], [50, 66, 110]], sun: [0.78, 0.22, 26, [236, 238, 230]], hills: [[42, 54, 90], [28, 38, 66], [14, 20, 38]], stars: true, seed: 41 },
  };
  const L = LOOKS[look];
  const px = new Uint8Array(w * height * 3);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rand = (n) => {
    const s = Math.sin(n * 127.1 + L.seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const shore = L.water ? Math.round(height * 0.72) : height;
  const ridge = (k, x) => {
    const top = 0.42 + (k / L.hills.length) * (L.water ? 0.26 : 0.46);
    let y = 0;
    for (let o = 1; o <= 5; o++) y += (Math.sin((x / w) * Math.PI * 2 * o * (0.8 + 0.3 * rand(k * 9 + o)) + rand(k * 13 + o * 5) * 6.28) * 0.075) / o;
    if (L.trees) y -= Math.abs(((x * (0.02 + 0.012 * k)) % 1) - 0.5) * (0.03 + 0.02 * k) * (0.6 + 0.8 * rand(Math.floor(x * (0.02 + 0.012 * k)) + k * 100));
    return (top + y) * height;
  };
  const tops = L.hills.map((_, k) => Float32Array.from({ length: w }, (_, x) => ridge(k, x)));
  const [sx, sy, sr, sunColor] = L.sun;
  const colorAt = (x, y) => {
    for (let k = L.hills.length - 1; k >= 0; k--) if (y > tops[k][x]) return mix(L.hills[k], L.sky[1], Math.min(0.35, Math.max(0, ((y - tops[k][x]) / height) * 0.9)) * (1 - k / L.hills.length));
    let c = mix(L.sky[0], L.sky[1], Math.min(1, y / (height * 0.62)));
    const far = Math.hypot(x - sx * w, y - sy * height);
    if (far < sr) return sunColor;
    c = mix(c, sunColor, 0.5 * Math.exp(-(far - sr) / 90));
    if (L.stars && rand(x * 0.37 + y * 91.3) > 0.9993) return [240, 240, 250];
    return c;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < w; x++) {
      let c;
      if (y < shore) c = colorAt(x, y);
      else {
        // The water shows what is over it, broken by small waves.
        const deep = (y - shore) / (height - shore);
        const up = Math.max(0, Math.round(shore - (y - shore) * 1.25));
        const sway = Math.min(w - 1, Math.max(0, Math.round(x + Math.sin(y * 0.55 + x * 0.012) * (2 + deep * 9))));
        c = mix(colorAt(sway, up), mix(L.water[0], L.water[1], deep), 0.45);
      }
      const i = (y * w + x) * 3;
      for (let k = 0; k < 3; k++) px[i + k] = Math.max(0, Math.min(255, Math.round(c[k])));
    }
  }
  return { w, h: height, px };
}

function smaller({ w, h, px }, side) {
  const nw = side;
  const nh = Math.round((h * side) / w);
  const out = new Uint8Array(nw * nh * 3);
  for (let y = 0; y < nh; y++) {
    const y0 = Math.floor((y * h) / nh);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / nh));
    for (let x = 0; x < nw; x++) {
      const x0 = Math.floor((x * w) / nw);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / nw));
      for (let k = 0; k < 3; k++) {
        let s = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) s += px[(yy * w + xx) * 3 + k];
        out[(y * nw + x) * 3 + k] = Math.round(s / ((y1 - y0) * (x1 - x0)));
      }
    }
  }
  return { w: nw, h: nh, px: out };
}

function png({ w, h, px }) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const b of body) crc = table[(crc ^ b) & 255] ^ (crc >>> 8);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  // Each line as the difference to the one above: smooth skies get small.
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (w * 3 + 1);
    raw[o] = y ? 2 : 0;
    for (let i = 0; i < w * 3; i++) raw[o + 1 + i] = (px[y * w * 3 + i] - (y ? px[(y - 1) * w * 3 + i] : 0)) & 255;
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
