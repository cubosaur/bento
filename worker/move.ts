/* A Bento moves: from a PC to a server, from a server to a PC, or from one to the other (Settings,
 * Hosting; src/lib/move.ts carries it). Every table goes as it is, some rows at a time, and each
 * part is sealed for the server it goes to (seal.ts), so what is behind a PIN or is a secret of the
 * server (the address of a calendar, the key of Garmin) is never readable on the way.
 *
 * The old place keeps all it has. The new one may have things already: then both are there, and of
 * one thing that both have the later change stays. */

import type { D1, D1Stmt } from './db';

type Row = Record<string, unknown>;
type Value = string | number | null;

/** The tables, and how many rows go at once (few of those with long texts). */
export const TABLES: Record<string, number> = {
  meta: 100,
  tags: 400,
  items: 400,
  series: 400,
  week_pages: 20,
  page_revisions: 20,
  events: 400,
  notes: 100,
  transcripts: 10,
  journal: 100,
  cycle_days: 400,
  routines: 400,
  routine_marks: 400,
  fitness_days: 100,
  fitness_activities: 100,
  canvas_groups: 400,
  canvases: 100,
  canvas_items: 200,
  canvas_tray: 200,
  edits: 400,
};
/** What belongs to one server alone. */
const NOT = new Set(['home', 'seal', 'last_backup']);
/** The locks: only the PIN and the choices of the person go, never an open door. */
const LOCKS = new Set(['journal', 'cycle', 'canvas']);

const parse = (text: unknown): Row => {
  try {
    const v: unknown = JSON.parse(String(text));
    return v && typeof v === 'object' ? (v as Row) : {};
  } catch {
    return {};
  }
};

async function columns(db: D1, table: string): Promise<{ all: string[]; key: string[] }> {
  const rows = (await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string; pk: number }>()).results;
  return { all: rows.map((r) => r.name), key: rows.filter((r) => r.pk).sort((a, b) => a.pk - b.pk).map((r) => r.name) };
}

/** How much there is to carry: the rows of each table, and the pictures. */
export async function whatIsHere(db: D1): Promise<Record<string, number>> {
  const names = Object.keys(TABLES);
  const counts = (await db.batch(names.map((t) => db.prepare(`SELECT count(*) AS n FROM ${t}`)))) as { results: { n: number }[] }[];
  return Object.fromEntries(names.map((t, i) => [t, counts[i].results[0].n]));
}

/** The next rows of a table. */
export async function rowsOf(db: D1, table: string, from: number): Promise<{ rows: Row[]; next: number | null }> {
  const { key } = await columns(db, table);
  const n = TABLES[table];
  const { results } = await db.prepare(`SELECT * FROM ${table} ORDER BY ${key.join()} LIMIT ?1 OFFSET ?2`).bind(n, from).all<Row>();
  const next = results.length === n ? from + n : null;
  if (table !== 'meta') return { rows: results, next };
  const rows = results
    .filter((r) => !NOT.has(String(r.key)))
    .map((r) => (LOCKS.has(String(r.key)) ? { ...r, value: JSON.stringify({ ...parse(r.value), sessions: [], devices: [], tickets: [] }) } : r));
  return { rows, next };
}

/** Is there nothing yet of a person? Then the tags to start with go: the person brings their own. */
export async function begin(db: D1): Promise<{ empty: boolean }> {
  const own = Object.keys(TABLES).filter((t) => !['meta', 'tags', 'edits', 'page_revisions'].includes(t));
  const row = await db.prepare(`SELECT ${own.map((t) => `EXISTS (SELECT 1 FROM ${t})`).join(' OR ')} AS some`).first<{ some: number }>();
  if (!row?.some) await db.prepare('DELETE FROM tags').run();
  return { empty: !row?.some };
}

/** Rows that came. `empty`: there was nothing here, so also every setting is taken as it was there. */
export async function takeRows(db: D1, table: string, rows: Row[], empty: boolean): Promise<void> {
  if (!rows.length) return;
  if (table === 'meta') return takeMeta(db, rows, empty);
  if (table === 'week_pages') rows = await joinPages(db, rows);
  const { all, key } = await columns(db, table);
  // (A server of another version may have a column more: what is not here is left out.)
  const names = all.filter((c) => c in rows[0]);
  const rest = names.filter((c) => !key.includes(c));
  const later = names.includes('updated_at') && rest.length ? `DO UPDATE SET ${rest.map((c) => `${c} = excluded.${c}`).join()} WHERE excluded.updated_at >= ${table}.updated_at` : 'DO NOTHING';
  const sql = `INSERT INTO ${table} (${names.join()}) VALUES (${names.map((_, i) => `?${i + 1}`).join()}) ON CONFLICT (${key.join()}) ${later}`;
  const all_: D1Stmt[] = rows.map((r) => db.prepare(sql).bind(...names.map((c) => (r[c] ?? null) as Value)));
  for (let i = 0; i < all_.length; i += 50) await db.batch(all_.slice(i, i + 50));
}

/** The notes of a week that both have: the cards of both. */
async function joinPages(db: D1, rows: Row[]): Promise<Row[]> {
  const out: Row[] = [];
  for (const r of rows) {
    const here = await db.prepare('SELECT * FROM week_pages WHERE week = ?').bind(String(r.week)).first<Row>();
    const mine = parse(here?.body).cards;
    const theirs = parse(r.body).cards;
    if (!here || !Array.isArray(mine) || !Array.isArray(theirs)) {
      out.push(r);
      continue;
    }
    const known = new Set(mine.map((c) => (c as Row).id));
    const more = theirs.filter((c) => !known.has((c as Row).id));
    if (more.length) out.push({ ...here, body: JSON.stringify({ ...parse(here.body), cards: [...mine, ...more] }), revision: Number(here.revision) + 1, updated_at: new Date().toISOString() });
  }
  return out;
}

async function takeMeta(db: D1, rows: Row[], empty: boolean): Promise<void> {
  for (const { key: k, value: v } of rows) {
    const [key, theirs] = [String(k), String(v)];
    if (NOT.has(key)) continue;
    const here = (await db.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>())?.value;
    let value: string | null = theirs;
    if (here !== undefined && !(empty && !LOCKS.has(key))) {
      const [a, b] = [parse(here), parse(theirs)];
      if (LOCKS.has(key)) value = !a.pin && b.pin ? JSON.stringify({ ...a, pin: b.pin, sessions: [] }) : null;
      else if (key === 'calendars' && Array.isArray(a) && Array.isArray(b)) value = JSON.stringify([...a, ...b.filter((c: Row) => !a.some((x: Row) => x.url === c.url))]);
      else if (key === 'eventTags' || key === 'eventRoles') value = JSON.stringify({ ...b, ...a });
      else value = null;
    }
    if (value !== null) await db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind(key, value).run();
  }
}
