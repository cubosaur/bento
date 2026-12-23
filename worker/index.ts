/* The Bento Worker.
 *
 * Serves the built app from ./dist as static assets, and this API:
 *
 *   GET    /api/boot                who is signed in, the server version, the tags, the settings,
 *                                   the names of the tagged tasks (hints), the plugins (order, off)
 *   GET    /api/me                  who is signed in, and the server version
 *   GET    /api/week?start=DATE     the seven days from that Monday: items (those of repeating tasks are
 *                                   made here), the repeat rules, and the weekly notes
 *   GET    /api/weeks               all tasks and weekly notes, for the copy on a device that has no connection later
 *   PUT    /api/items/:id           create or replace one item. The saves of items, tags, events, notes and routines may
 *                                   say which fields changed and how long ago (X-Bento-Ages, X-Bento-Age,
 *                                   X-Bento-Device, _base in the body: merge.ts); the answer is the thing as it is now
 *   DELETE /api/items/:id           mark one item (and its sub-items) deleted
 *   PUT    /api/series/:id          make the item { itemId } repeat by this rule, or change its rule
 *   DELETE /api/series/:id?from=DAY stop the repeat: its open items after that day go
 *   PUT    /api/pages/:week         save the weekly notes { body, baseRevision }; 409 if another device saved first
 *   GET    /api/tags                the tags, each with the number of items that carry it
 *   PUT    /api/tags/:id            create or replace one tag
 *   DELETE /api/tags/:id            delete one tag: what was under it or carried it moves to its parent
 *   GET    /api/events?from&to      the events of these days, and all repeating events that can fall in them
 *   GET    /api/events/dropped?from&to  the events imported from Teams that were deleted in Bento on these days
 *   PUT    /api/events/:id          create or replace one event
 *   DELETE /api/events/:id          delete one event
 *   GET    /api/notes?kind=         meeting notes or achievements, newest first
 *   PUT    /api/notes/:id           create or replace one note (a meeting note made from a meeting: eventId, start)
 *   DELETE /api/notes/:id           delete one note
 *   PUT    /api/event-tags          the tags given to events of Google calendars { tags: { <id of the event in Google>: <tag id> } }
 *   PUT    /api/event-roles         how the person takes part in events of Google calendars { roles: { <id of the event in Google>: host | active | passive | ignore } }
 *   PUT    /api/plugins             the order of the plugins of the page and the ones that are off { order: [id], off: [id] }
 *   POST   /api/sealed/:what        journal | cycle: something written without a connection, sealed for this server { box } (seal.ts)
 *   PUT    /api/prefs               the settings of the person, one for all devices { set: { <name>: <value> } }: each gets a new number
 *   PUT    /api/media/:id           store one image (PNG, JPEG, WebP or GIF, at most 10 MB) in R2
 *   GET    /api/media/:id           that image
 *   PUT    /api/settings            save the settings (the logo)
 *   GET    /api/calendars           the linked Google calendars (name and tag; never the address)
 *   POST   /api/calendars           link one by its secret iCal address { url }
 *   PUT    /api/calendars/:id       its name or its tag
 *   DELETE /api/calendars/:id       take the link away
 *   GET    /api/calendars/:id/feed  the iCal file of that calendar, read from Google now
 *   GET    /api/journal/state?day=  the journal: is a PIN set, is it open for this page, a wait, has the day a text
 *   POST   /api/journal/unlock      { pin } or { device, secret }: the key of an open door (header X-Journal-Key)
 *   POST   /api/journal/lock        close that door
 *   PUT    /api/journal/pin         set, change or take away the PIN { pin, current } or { pin, reset: true }
 *   POST   /api/journal/reset       Forgot PIN: a sign-in after this may set a new PIN
 *   GET    /api/journal?from&to     the text of these days (open only)
 *   PUT    /api/journal/day/:day    the text of one day { body } (empty: the day has none; open only)
 *   POST   /api/journal/devices     let this device in without the PIN (open, or { pin }): { id, secret }; DELETE /:id forgets it
 *   PUT    /api/journal/in-export   the journal is in Export everything { on, pin }
 *   POST   /api/journal/ticket      { pin }: a ticket for GET /api/journal/export.txt?t= (the journal as text)
 *   POST   /api/journal/delete      { pin }: delete every day
 *   GET    /api/cycle/state?today=  Health: is a PIN set, is it open for this page, a wait, its settings; with today: the days until the next period
 *   POST   /api/cycle/unlock        { pin }: the key of an open door (header X-Cycle-Key); POST /api/cycle/lock closes it
 *   PUT    /api/cycle/pin           set, change or take away the PIN { pin, current } or { pin, reset: true }; POST /api/cycle/reset: Forgot PIN
 *   PUT    /api/cycle/settings      { usual, period, migraine }: the usual cycle, and which halves are tracked
 *   GET    /api/cycle?from&to&today the days with a period or a migraine, and the estimate of the next period (open only)
 *   PUT    /api/cycle/day/:day      { period, migraine, today }: one day (neither: the day has no row; open only)
 *   PUT    /api/cycle/in-export     Health is in Export everything { on, pin }; POST /api/cycle/delete { pin }: delete every day
 *   GET    /api/canvas              Canvas: the canvases (of a locked one only its name, group and tag), the groups, the tray
 *   PUT    /api/canvas/boards/:id   create or change one canvas { name, groupId, tagId, locked, pin }; one that was deleted comes back
 *   GET    /api/canvas/boards/:id?since=REV  what is on it; with since: what changed and went after that save (a locked one: open only)
 *   PUT    /api/canvas/boards/:id/items  save { set: [thing], del: [id], cover, words } (a locked one: open only)
 *   POST   /api/canvas/boards/:id/copy   { to, name, pin }: a copy with that id; POST …/delete { pin }: delete it
 *   PUT    /api/canvas/groups/:id   create or replace one group { name, sort }; DELETE: its canvases stay, in no group
 *   GET    /api/canvas/tray?board=  the tray, and the number of the last save of that canvas
 *   PUT    /api/canvas/tray/:id     put one thing into the tray { kind: image | text | link, device, … }; DELETE takes it out
 *   GET    /api/canvas/state        its lock: is a PIN set, is it open for this page, a wait; POST /unlock, /lock, /reset and PUT /pin, /in-export as Health (header X-Canvas-Key)
 *   GET    /api/routines            Consistency: the routines, what was done on which day, and the share of a day that counts for the streak
 *   PUT    /api/routines/:id        create or replace one routine { name, cadence: day | week | month, times, sort, first, until }
 *   PUT    /api/routines/:id/day/:day  { state: 0 nothing, 1 done, 2 a rest day }
 *   PUT    /api/routines/target     { target }: that share, in percent
 *   GET    /api/fitness/state       Fitness: is Garmin connected, the last reading, what went wrong, is more to read (never the key)
 *   PUT    /api/fitness/key         { key }: connect Garmin (the key is tried first); DELETE disconnects
 *   POST   /api/fitness/read        { today, force }: one step of reading Garmin; again while the answer says `more`
 *   GET    /api/fitness?from&to     the days with their numbers, and the activities
 *   GET    /api/fitness/day/:day    the curves of one day (heart rate, HRV, Body Battery, blood oxygen)
 *   PUT    /api/fitness/in-export   Fitness is in Export everything { on }; POST /api/fitness/delete: delete all of it, and disconnect
 *   GET    /api/export              everything but the images, as one JSON file (the journal, Health and Fitness only when asked for)
 *   GET    /api/health              version, time of the last backup
 *   POST   /api/backup              run the nightly backup now
 *
 * Every request reaches this code first, also the ones for the page (assets.run_worker_first
 * in wrangler.jsonc), and must carry a valid Cloudflare Access token for the Access
 * application "Bento" and an email on ACCESS_ALLOWED_EMAILS (access.ts). So a hostname that is
 * bound to this Worker but not covered by Access shows nothing, not even the page. The one
 * exception is local development: DEV_ACCESS_BYPASS = "local-only" on a loopback connection
 * (npm run dev). That variable is never set in wrangler.jsonc.
 *
 * All data is in Cloudflare: text in the D1 database, images in the R2 bucket bento-media.
 */

import pkg from '../package.json';
import { pastWith, repeatsOn, type PastRule, type SeriesRule } from '../shared/series';
import type { D1, D1Stmt, R2 } from './db';
import { ACCESS_HEADER, AccessError, createVerifier, type Verifier } from './access';
import { GARMIN, garminGet, garminToken, GarminError, readActivities, readAge, readBattery, readDays, readFood, readHeart, readHrv, readHrvNight, readMoving, readNights, readOxygen, readVo2, readWeight, readZones, type Activity } from './garmin';
import { mayDelete, merge, mergeList, mergeMap, sentOf, type Sent } from './merge';
import { begin, rowsOf, TABLES, takeRows, whatIsHere } from './move';
import { newSealKey, openBox, sealFor, type Box, type SealKey } from './seal';

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB: D1;
  MEDIA: R2;
  BACKUPS: R2;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ACCESS_ALLOWED_EMAILS?: string;
  DEV_ACCESS_BYPASS?: string;
  /** A Bento on a PC (desktop/src-tauri/src/local): the app that runs this code let the question in.
   *  `device`: another device of the person asks, not a window of that PC. `proven`: when the person
   *  last showed Windows that it is them. (A function: no setting of a server can be one.) */
  LOCAL?: () => { device: boolean; proven: number };
  /** There the copy of the night is one of the whole data file. */
  COPY?: () => void;
  /** Local development only: a stand-in for Garmin (scripts/garmin-proxy.mjs). */
  GARMIN_HOST?: string;
}

const VERSION = pkg.version;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[\w-]{1,64}$/;
const STATES = new Set(['open', 'done', 'dropped']);
const REPEATS = new Set(['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly']);
/** How the person takes part in an event (version 1.24), the most first; none: N/A, set by hand (1.26). */
const ROLES = new Set(['host', 'active', 'passive', 'ignore', 'none']);
const NOTE_KINDS = new Set(['meeting', 'achievement']);
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_TEXT = 2000;
const MAX_NOTE = 100_000;
/** D1 stores at most 2 MB in one value: the weekly notes (text and pen strokes) stay well under it. */
const MAX_PAGE = 1_500_000;
const MAX_IMAGE = 10 * 1024 * 1024;
const REVISION_GAP_MS = 10 * 60 * 1000;
const BACKUPS_KEPT = 30;

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

const nowIso = () => new Date().toISOString();

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'the request body is not a JSON object');
  }
}

/** An id of another row, or null. */
function optionalId(value: unknown, name: string): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !ID_RE.test(value)) throw new HttpError(400, `${name} is not a valid id`);
  return value;
}

function text(value: unknown, name: string, max: number, min = 0): string {
  if (typeof value !== 'string' || value.length > max || value.trim().length < min) throw new HttpError(400, `${name} must be text of ${min} to ${max} characters`);
  return value;
}

let verifier: Verifier | null = null;
let verifierKey = '';

/** Forgot PIN: how the person shows that it is them. At Cloudflare: a new sign-in. On a PC: Windows
 *  asks them (its PIN, a finger, the face), only there and not on another device. Local
 *  development has nothing of it: there the new PIN is set at once. */
function askAnew(request: Request, env: Env): Response {
  if (typeof env.LOCAL === 'function') {
    if (env.LOCAL().device) throw new HttpError(403, 'a new PIN is set on the PC that has your Bento');
    return json(200, { signOut: false, windows: true });
  }
  return json(200, { signOut: !isDev(request, env) });
}

const isDev = (request: Request, env: Env): boolean => env.DEV_ACCESS_BYPASS === 'local-only' && ['127.0.0.1', '::1'].includes(request.headers.get('cf-connecting-ip') ?? '');

/** The name of a Bento on a PC, in the place of the address of a person: a page that kept a copy
 *  of another one sees that it is not the same. */
async function homeOf(env: Env): Promise<string> {
  const read = () => env.DB.prepare("SELECT value FROM meta WHERE key = 'home'").first<{ value: string }>();
  const row = await read();
  if (row) return row.value;
  await env.DB.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('home', ?)").bind(`pc:${randomHex(8)}`).run();
  return (await read())!.value;
}

async function identify(request: Request, env: Env): Promise<string> {
  if (typeof env.LOCAL === 'function') return homeOf(env);
  // Local development only: wrangler dev rewrites the host to the address of Bento, but the
  // connecting address stays loopback. At Cloudflare's edge CF-Connecting-IP is always set by
  // Cloudflare to the client's public address, so this can never match in production.
  if (isDev(request, env)) return 'dev@localhost';
  const key = `${env.ACCESS_TEAM_DOMAIN}|${env.ACCESS_AUD}|${env.ACCESS_ALLOWED_EMAILS}`;
  if (!verifier || key !== verifierKey) {
    verifier = createVerifier({
      teamDomain: env.ACCESS_TEAM_DOMAIN,
      aud: env.ACCESS_AUD,
      allowedEmails: String(env.ACCESS_ALLOWED_EMAILS || '').split(','),
    });
    verifierKey = key;
  }
  const claims = await verifier.verify(request.headers.get(ACCESS_HEADER));
  return String(claims.email || '');
}

// ---------- items ----------

interface ItemRow {
  id: string;
  day: string;
  text: string;
  state: string;
  parent_id: string | null;
  sort: number;
  tag_id: string | null;
  series_id: string | null;
  /** 1.67: the task this one is a copy of (made for a sub-task moved to another day), or null. */
  copy_of?: string | null;
  created_at: string;
  updated_at: string;
}

const itemOut = (r: ItemRow) => ({ id: r.id, day: r.day, text: r.text, state: r.state, parentId: r.parent_id, sort: r.sort, tagId: r.tag_id, seriesId: r.series_id, copyOf: r.copy_of ?? null, createdAt: r.created_at, updatedAt: r.updated_at });

/** The tag a thing may have: of a deleted one the tag above it (another device deleted it). */
async function liveTag(env: Env, id: string | null): Promise<string | null> {
  for (let steps = 0; id && steps < 64; steps++) {
    const row = await env.DB.prepare('SELECT parent_id, deleted_at FROM tags WHERE id = ?').bind(id).first<{ parent_id: string | null; deleted_at: string | null }>();
    if (!row?.deleted_at) return id;
    id = row.parent_id;
  }
  return null;
}

async function putItem(env: Env, id: string, sent: Sent, mine: Record<string, unknown>) {
  const old = await env.DB.prepare('SELECT * FROM items WHERE id = ?').bind(id).first<ItemRow & { deleted_at: string | null }>();
  // Only its place in the list changed there, and it was deleted here: it stays deleted.
  if (old?.deleted_at && sent.fields && Object.keys(sent.fields).every((f) => f === 'sort')) return { gone: true };
  const { body, keep } = await merge(env.DB, 'item', id, sent, mine, old && { day: old.day, text: old.text, state: old.state, parentId: old.parent_id, sort: old.sort, tagId: old.tag_id }, { together: [['day', 'parentId']] });
  const { day, state, sort } = body;
  if (!isDate(day)) throw new HttpError(400, 'day must be a date (YYYY-MM-DD)');
  const itemText = text(body.text, 'text', MAX_TEXT, 1);
  if (typeof state !== 'string' || !STATES.has(state)) throw new HttpError(400, 'state must be open, done or dropped');
  const parentId = optionalId(body.parentId, 'parentId');
  if (parentId === id) throw new HttpError(400, 'an item cannot be its own parent');
  const tagId = await liveTag(env, optionalId(body.tagId, 'tagId'));
  if (typeof sort !== 'number' || !Number.isFinite(sort)) throw new HttpError(400, 'sort must be a number');
  // A copy (1.67) stays one: the first word counts (a page before 1.67 sends none).
  const copyOf = optionalId(body.copyOf, 'copyOf');
  const now = nowIso();
  const save = env.DB.prepare(
    `INSERT INTO items (id, day, text, state, parent_id, sort, tag_id, copy_of, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?9, ?8, ?8)
     ON CONFLICT (id) DO UPDATE SET day = ?2, text = ?3, state = ?4, parent_id = ?5, sort = ?6, tag_id = ?7, copy_of = COALESCE(items.copy_of, ?9), updated_at = ?8, deleted_at = NULL`,
  )
    .bind(id, day, itemText, state, parentId, sort, tagId, now, copyOf);
  // A sub-item that was changed since its task was deleted brings its task back.
  await env.DB.batch([save, keep, ...(parentId ? [env.DB.prepare('UPDATE items SET deleted_at = NULL, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NOT NULL').bind(now, parentId)] : [])]);
  const row = await env.DB.prepare('SELECT * FROM items WHERE id = ?').bind(id).first<ItemRow>();
  // The text or the tag of a repeating task was changed by hand: the series and its open tasks
  // after this one get them too. (Only when asked: a tick on an old task must not do it.)
  if (body.spread === true && row!.series_id) {
    await env.DB.batch([
      env.DB.prepare('UPDATE series SET text = ?1, tag_id = ?2, updated_at = ?3 WHERE id = ?4 AND deleted_at IS NULL').bind(itemText, tagId, now, row!.series_id),
      env.DB.prepare("UPDATE items SET text = ?1, tag_id = ?2, updated_at = ?3 WHERE series_id = ?4 AND day > ?5 AND state = 'open' AND deleted_at IS NULL").bind(itemText, tagId, now, row!.series_id, day),
    ]);
  }
  return itemOut(row!);
}

/** The names of the tasks that have a tag, the newest first, each name once: what the page
 *  needs to give a new task the tag that tasks with its name had (src/lib/tagMemory.ts). */
async function tagHints(env: Env) {
  // The tasks and (since 1.25) the events that have a tag: a meeting imported from Teams next
  // week gets the tag this one has.
  const rows = await env.DB.prepare(
    `SELECT text, tagId FROM (
       SELECT substr(i.text, 1, 120) AS text, i.tag_id AS tagId, i.updated_at AS at FROM items i JOIN tags t ON t.id = i.tag_id AND t.deleted_at IS NULL WHERE i.deleted_at IS NULL
       UNION ALL
       SELECT substr(e.title, 1, 120), e.tag_id, e.updated_at FROM events e JOIN tags t ON t.id = e.tag_id AND t.deleted_at IS NULL WHERE e.deleted_at IS NULL
     ) ORDER BY at DESC LIMIT 4000`,
  ).all<{ text: string; tagId: string }>();
  const seen = new Set<string>();
  const out: { text: string; tagId: string }[] = [];
  for (const r of rows.results) {
    const key = r.text.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= 800) break;
  }
  return out;
}

/** The names of the events with a participation, the newest first (version 1.26): a meeting
 *  imported from Teams gets the participation the same meeting had. */
async function roleHints(env: Env) {
  const rows = await env.DB.prepare(
    `SELECT substr(title, 1, 120) AS text, role FROM events WHERE deleted_at IS NULL AND role IS NOT NULL ORDER BY updated_at DESC LIMIT 4000`,
  ).all<{ text: string; role: string }>();
  const seen = new Set<string>();
  const out: { text: string; role: string }[] = [];
  for (const r of rows.results) {
    const key = r.text.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= 800) break;
  }
  return out;
}

async function deleteItem(env: Env, id: string, sent: Sent) {
  const now = nowIso();
  const kids = await env.DB.prepare('SELECT id FROM items WHERE parent_id = ? AND deleted_at IS NULL').bind(id).all<{ id: string }>();
  if (!(await mayDelete(env.DB, 'item', [id, ...kids.results.map((k) => k.id)], sent))) {
    const row = await env.DB.prepare('SELECT * FROM items WHERE id = ? AND deleted_at IS NULL').bind(id).first<ItemRow>();
    if (row) return { kept: itemOut(row) };
  }
  await env.DB.prepare('UPDATE items SET deleted_at = ?1, updated_at = ?1 WHERE (id = ?2 OR parent_id = ?2) AND deleted_at IS NULL').bind(now, id).run();
  return { ok: true };
}

// ---------- tasks that repeat ----------

interface SeriesRow extends SeriesRule {
  id: string;
  text: string;
  tag_id: string | null;
  sort: number;
  first_day: string;
  /** The rules before, oldest first, as JSON (migration 0012); NULL: none. */
  history?: string | null;
  deleted_at?: string | null;
}

function pastOf(s: SeriesRow): PastRule[] {
  if (!s.history) return [];
  try {
    const list = JSON.parse(s.history);
    return Array.isArray(list) ? list.filter((p) => p && isDate(p.upto) && isDate(p.anchor) && UNITS.has(p.unit)) : [];
  } catch {
    return [];
  }
}

/** With all a page needs to work out its tasks itself (shared/series.ts). */
const seriesOut = (r: SeriesRow) => ({ id: r.id, anchor: r.anchor, unit: r.unit, every: r.every, weekdays: r.weekdays ? r.weekdays.split(',').map(Number) : [], until: r.until, text: r.text, tagId: r.tag_id, sort: r.sort, firstDay: r.first_day, past: pastOf(r) });
const ruleOf = (r: SeriesRow) => ({ ...r, firstDay: r.first_day, past: pastOf(r) });

const UNITS = new Set(['day', 'week', 'month']);

/** Make the tasks of the repeating series for the days from..to that are not there yet. A task
 *  has the id "<series>-<day>", so one that was deleted (a mark) or moved is not made again. */
async function materialize(env: Env, from: string, to: string, series: SeriesRow[]) {
  const want: { id: string; day: string; s: SeriesRow }[] = [];
  for (const s of series) {
    const rule = ruleOf(s);
    for (let day = from; day <= to; day = addDays(day, 1)) if (repeatsOn(rule, day)) want.push({ id: `${s.id}-${day}`, day, s });
  }
  if (!want.length) return;
  const have = new Set<string>();
  for (let i = 0; i < want.length; i += 80) {
    const part = want.slice(i, i + 80);
    const rows = await env.DB.prepare(`SELECT id FROM items WHERE id IN (${part.map(() => '?').join(',')})`)
      .bind(...part.map((w) => w.id))
      .all<{ id: string }>();
    for (const r of rows.results) have.add(r.id);
  }
  const missing = want.filter((w) => !have.has(w.id));
  if (!missing.length) return;
  const now = nowIso();
  await env.DB.batch(
    missing.map((w) =>
      env.DB.prepare("INSERT OR IGNORE INTO items (id, day, text, state, parent_id, sort, tag_id, series_id, created_at, updated_at) VALUES (?1, ?2, ?3, 'open', NULL, ?4, ?5, ?6, ?7, ?7)").bind(w.id, w.day, w.s.text, w.s.sort, w.s.tag_id, w.s.id, now),
    ),
  );
}

/** The open tasks of a series (?1) after a day (?2) that nobody touched: still on their own day, no sub-items. */
const UNTOUCHED = "series_id = ?1 AND day > ?2 AND state = 'open' AND deleted_at IS NULL AND id = series_id || '-' || day AND NOT EXISTS (SELECT 1 FROM items k WHERE k.parent_id = items.id AND k.deleted_at IS NULL)";

/** Make an item repeat, or change its rule. The rule counts from the day of that item; the open
 *  tasks after it go, and are made again by the new rule the next time their week is opened. */
async function putSeries(env: Env, id: string, body: Record<string, unknown>) {
  const itemId = optionalId(body.itemId, 'itemId');
  if (!itemId) throw new HttpError(400, 'itemId is missing');
  const { unit, every, until } = body;
  if (typeof unit !== 'string' || !UNITS.has(unit)) throw new HttpError(400, 'unit must be day, week or month');
  if (typeof every !== 'number' || !Number.isInteger(every) || every < 1 || every > 99) throw new HttpError(400, 'every must be a number from 1 to 99');
  const days = Array.isArray(body.weekdays) ? [...new Set(body.weekdays as unknown[])] : [];
  if (days.some((d) => typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 6)) throw new HttpError(400, 'weekdays must be numbers from 0 (Monday) to 6');
  if (unit === 'week' && !days.length) throw new HttpError(400, 'a weekly repeat needs at least one day');
  const weekdays = unit === 'week' ? (days as number[]).sort((a, b) => a - b).join(',') : '';
  if (until != null && !isDate(until)) throw new HttpError(400, 'until must be a date (YYYY-MM-DD)');

  const item = await env.DB.prepare('SELECT * FROM items WHERE id = ? AND deleted_at IS NULL').bind(itemId).first<ItemRow>();
  if (!item) throw new HttpError(404, 'no such item');
  if (item.parent_id) throw new HttpError(400, 'a sub-item cannot repeat');
  if (item.series_id && item.series_id !== id) throw new HttpError(400, 'the item belongs to another repeat');
  const last = until ?? null;
  if (last && last < item.day) throw new HttpError(400, 'until is before the day of the item');

  // A rule changed on a later task of the series counts from that task on (1.76): the days
  // before it keep the rules they had. The rule set on its first task, or a repeat started
  // again after it was stopped, has no rules before.
  const old = await env.DB.prepare('SELECT * FROM series WHERE id = ?').bind(id).first<SeriesRow>();
  const { firstDay, past } = pastWith(old && !old.deleted_at ? ruleOf(old) : null, item.day);

  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO series (id, text, tag_id, sort, first_day, anchor, unit, every, weekdays, until, created_at, updated_at, history)
       VALUES (?1, ?2, ?3, ?4, ?11, ?5, ?6, ?7, ?8, ?9, ?10, ?10, ?12)
       ON CONFLICT (id) DO UPDATE SET text = ?2, tag_id = ?3, sort = ?4, first_day = ?11, anchor = ?5, unit = ?6, every = ?7, weekdays = ?8, until = ?9, history = ?12, updated_at = ?10, deleted_at = NULL`,
    ).bind(id, item.text, item.tag_id, item.sort, item.day, unit, every, weekdays, last, now, firstDay, past.length ? JSON.stringify(past) : null),
    env.DB.prepare('UPDATE items SET series_id = ?1, updated_at = ?2 WHERE id = ?3').bind(id, now, itemId),
    env.DB.prepare(`DELETE FROM items WHERE ${UNTOUCHED} AND id != ?3`).bind(id, item.day, itemId),
  ]);
  const row = await env.DB.prepare('SELECT * FROM series WHERE id = ?').bind(id).first<SeriesRow>();
  return seriesOut(row!);
}

/** Stop a repeat: the tasks up to that day stay, the open ones after it go. */
async function deleteSeries(env: Env, id: string, from: string | null) {
  if (!isDate(from)) throw new HttpError(400, 'from must be a date (YYYY-MM-DD)');
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('UPDATE series SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NULL').bind(id, now),
    env.DB.prepare(`DELETE FROM items WHERE ${UNTOUCHED}`).bind(id, from),
  ]);
}

// ---------- weekly notes ----------

interface PageRow {
  week: string;
  body: string;
  revision: number;
  updated_at: string;
}

const pageOut = (week: string, r: PageRow | null) => ({ week, body: r?.body ?? '', revision: r?.revision ?? 0, updatedAt: r?.updated_at ?? null });

async function putPage(env: Env, week: string, body: Record<string, unknown>) {
  const pageBody = body.body;
  const base = body.baseRevision;
  if (typeof pageBody !== 'string' || pageBody.length > MAX_PAGE) throw new HttpError(413, 'the weekly notes of this week are too large to save: delete a sketch');
  if (typeof base !== 'number' || !Number.isInteger(base) || base < 0) throw new HttpError(400, 'baseRevision must be a whole number');
  const current = await env.DB.prepare('SELECT * FROM week_pages WHERE week = ?').bind(week).first<PageRow>();
  // Since 1.69 the notes are cards ({"v":3,…}). A page from before (a window that was open
  // through the update) would save a canvas over them: it is asked to load Bento again.
  const cards = (b: string) => b.startsWith('{"v":3');
  if (current && cards(current.body) && pageBody && !cards(pageBody)) throw new HttpError(400, 'Bento was updated: reload it to save the weekly notes');
  const currentRevision = current?.revision ?? 0;
  if (base !== currentRevision) return json(409, { error: 'these notes were saved on another device', page: pageOut(week, current) });

  const now = nowIso();
  const statements: D1Stmt[] = [];
  if (current && current.body !== pageBody) {
    const last = await env.DB.prepare('SELECT saved_at FROM page_revisions WHERE week = ? ORDER BY revision DESC LIMIT 1').bind(week).first<{ saved_at: string }>();
    if (!last || Date.now() - Date.parse(last.saved_at) > REVISION_GAP_MS) {
      statements.push(env.DB.prepare('INSERT OR REPLACE INTO page_revisions (week, revision, body, saved_at) VALUES (?, ?, ?, ?)').bind(week, current.revision, current.body, now));
    }
  }
  statements.push(
    env.DB.prepare(
      `INSERT INTO week_pages (week, body, revision, updated_at) VALUES (?1, ?2, 1, ?3)
       ON CONFLICT (week) DO UPDATE SET body = ?2, revision = revision + 1, updated_at = ?3`,
    ).bind(week, pageBody, now),
  );
  await env.DB.batch(statements);
  const saved = await env.DB.prepare('SELECT * FROM week_pages WHERE week = ?').bind(week).first<PageRow>();
  return json(200, pageOut(week, saved));
}

// ---------- tags ----------

interface TagRow {
  id: string;
  name: string;
  parent_id: string | null;
  color: string | null;
  sort: number;
}

// A tag is a name and a colour: no shape since 1.55 (migration 0009).
const tagOut = (r: TagRow) => ({ id: r.id, name: r.name, parentId: r.parent_id, color: r.color, sort: r.sort });

async function liveTags(env: Env): Promise<TagRow[]> {
  return (await env.DB.prepare('SELECT id, name, parent_id, color, sort FROM tags WHERE deleted_at IS NULL ORDER BY sort, name').all<TagRow>()).results;
}

/** The tags with how many tasks (all, open), own events and notes have each one (1.81: the events
 *  and notes too, so a delete asks also for a tag that no task has). */
async function listTags(env: Env) {
  type N = { tag_id: string; n: number };
  const [tags, counts, events, notes] = await Promise.all([
    liveTags(env),
    env.DB.prepare("SELECT tag_id, COUNT(*) AS total, SUM(state = 'open') AS open FROM items WHERE deleted_at IS NULL AND tag_id IS NOT NULL GROUP BY tag_id").all<{ tag_id: string; total: number; open: number }>(),
    env.DB.prepare('SELECT tag_id, COUNT(*) AS n FROM events WHERE deleted_at IS NULL AND tag_id IS NOT NULL GROUP BY tag_id').all<N>(),
    // (Canvases with the notes: the page asks only whether anything has the tag.)
    env.DB.prepare('SELECT tag_id, COUNT(*) AS n FROM (SELECT tag_id FROM notes WHERE deleted_at IS NULL UNION ALL SELECT tag_id FROM canvases WHERE deleted_at IS NULL) WHERE tag_id IS NOT NULL GROUP BY tag_id').all<N>(),
  ]);
  const byTag = new Map(counts.results.map((c) => [c.tag_id, c]));
  const eventsOf = new Map(events.results.map((c) => [c.tag_id, c.n]));
  const notesOf = new Map(notes.results.map((c) => [c.tag_id, c.n]));
  return tags.map((t) => ({ ...tagOut(t), total: byTag.get(t.id)?.total ?? 0, open: byTag.get(t.id)?.open ?? 0, events: eventsOf.get(t.id) ?? 0, notes: notesOf.get(t.id) ?? 0 }));
}

async function putTag(env: Env, id: string, sent: Sent, mine: Record<string, unknown>) {
  const old = await env.DB.prepare('SELECT id, name, parent_id, color, sort, deleted_at FROM tags WHERE id = ?').bind(id).first<TagRow & { deleted_at: string | null }>();
  if (old?.deleted_at && sent.fields && Object.keys(sent.fields).every((f) => f === 'sort')) return { gone: true };
  const { body, keep } = await merge(env.DB, 'tag', id, sent, mine, old && { name: old.name, parentId: old.parent_id, color: old.color, sort: old.sort });
  const name = text(body.name, 'name', 60, 1).trim();
  let parentId = await liveTag(env, optionalId(body.parentId, 'parentId'));
  const color = body.color == null || body.color === '' ? null : text(body.color, 'color', 20, 1);
  const sort = body.sort;
  if (typeof sort !== 'number' || !Number.isFinite(sort)) throw new HttpError(400, 'sort must be a number');
  if (parentId) {
    // A tag cannot go under itself or under a tag that is under it (two devices can ask for that
    // together: it then stays where it is), and not under one that is not there.
    const parents = new Map((await liveTags(env)).map((t) => [t.id, t.parent_id]));
    const wrong = (to: string | null): boolean => {
      for (let p: string | null | undefined = to, steps = 0; p; p = parents.get(p), steps++) if (p === id || steps > 64) return true;
      return !!to && !parents.has(to);
    };
    if (wrong(parentId)) parentId = old && !old.deleted_at && !wrong(old.parent_id) ? old.parent_id : null;
  }
  const now = nowIso();
  const save = env.DB.prepare(
    `INSERT INTO tags (id, name, parent_id, color, sort, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
     ON CONFLICT (id) DO UPDATE SET name = ?2, parent_id = ?3, color = ?4, sort = ?5, updated_at = ?6, deleted_at = NULL`,
  )
    .bind(id, name, parentId, color, sort, now);
  await env.DB.batch([save, keep]);
  return { id, name, parentId, color, sort };
}

/** What was under the tag, and what carried it, moves to its parent (or has no tag). */
async function deleteTag(env: Env, id: string, sent: Sent) {
  const tag = await env.DB.prepare('SELECT id, name, parent_id, color, sort FROM tags WHERE id = ? AND deleted_at IS NULL').bind(id).first<TagRow>();
  if (!tag) return { ok: true };
  if (!(await mayDelete(env.DB, 'tag', [id], sent))) return { kept: tagOut(tag) };
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('UPDATE tags SET parent_id = ?1, updated_at = ?3 WHERE parent_id = ?2 AND deleted_at IS NULL').bind(tag.parent_id, id, now),
    env.DB.prepare('UPDATE items SET tag_id = ?1, updated_at = ?3 WHERE tag_id = ?2').bind(tag.parent_id, id, now),
    env.DB.prepare('UPDATE series SET tag_id = ?1, updated_at = ?3 WHERE tag_id = ?2').bind(tag.parent_id, id, now),
    env.DB.prepare('UPDATE events SET tag_id = ?1, updated_at = ?3 WHERE tag_id = ?2').bind(tag.parent_id, id, now),
    env.DB.prepare('UPDATE notes SET tag_id = ?1, updated_at = ?3 WHERE tag_id = ?2').bind(tag.parent_id, id, now),
    env.DB.prepare('UPDATE canvases SET tag_id = ?1, updated_at = ?3 WHERE tag_id = ?2').bind(tag.parent_id, id, now),
    env.DB.prepare('UPDATE tags SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1').bind(id, now),
  ]);
  const links = await getCalendars(env);
  if (links.some((c) => c.tagId === id)) await saveCalendars(env, links.map((c) => (c.tagId === id ? { ...c, tagId: tag.parent_id } : c)));
  // The tags of Google events move too (1.81: until then they kept the id of the deleted tag,
  // and showed no tag after a restart).
  const eventTags = await getEventTags(env);
  if (Object.values(eventTags).includes(id)) {
    const next: Record<string, string> = {};
    for (const [uid, t] of Object.entries(eventTags)) {
      if (t !== id) next[uid] = t;
      else if (tag.parent_id) next[uid] = tag.parent_id;
    }
    await env.DB.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind('eventTags', JSON.stringify(next)).run();
  }
  return { ok: true };
}

// ---------- calendar events ----------

interface EventRow {
  id: string;
  day: string;
  start_min: number | null;
  end_min: number | null;
  title: string;
  location: string;
  tag_id: string | null;
  repeat: string;
  until: string | null;
  role: string | null;
  end_day: string | null;
  origin: string | null;
  skip: string | null;
}

/** The repeats left out of an event (1.38), from its column: a list of days, or none. */
const skipOf = (v: string | null | undefined): string[] | undefined => {
  const list = parseJson(v);
  return Array.isArray(list) && list.length ? list.filter(isDate) : undefined;
};

const eventOut = (r: EventRow) => ({ id: r.id, day: r.day, start: r.start_min, end: r.end_min, title: r.title, location: r.location, tagId: r.tag_id, repeat: r.repeat, until: r.until, role: r.role ?? null, endDay: r.end_day ?? null, origin: r.origin ?? null, skip: skipOf(r.skip) });

const isMinute = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1440;

async function putEvent(env: Env, id: string, sent: Sent, mine: Record<string, unknown>) {
  const old = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first<EventRow>();
  const { body, keep } = await merge(env.DB, 'event', id, sent, mine, old && { ...eventOut(old), skip: skipOf(old.skip) ?? [] }, { together: [['day', 'start', 'end', 'endDay', 'repeat', 'until']], lists: ['skip'] });
  const { day, repeat } = body;
  if (!isDate(day)) throw new HttpError(400, 'day must be a date (YYYY-MM-DD)');
  const title = text(body.title, 'title', 200, 1).trim();
  const location = text(body.location ?? '', 'location', 500);
  const start = body.start == null ? null : body.start;
  const end = body.end == null ? null : body.end;
  if (start !== null && !isMinute(start)) throw new HttpError(400, 'start must be minutes from midnight');
  if (end !== null && (!isMinute(end) || start === null || end < start)) throw new HttpError(400, 'end must be minutes from midnight, not before the start');
  if (typeof repeat !== 'string' || !REPEATS.has(repeat)) throw new HttpError(400, 'repeat is not a known value');
  const until = body.until == null || body.until === '' ? null : body.until;
  if (until !== null && (!isDate(until) || until < day)) throw new HttpError(400, 'until must be a date on or after the day');
  const tagId = await liveTag(env, optionalId(body.tagId, 'tagId'));
  const role = body.role == null || body.role === '' ? null : body.role;
  if (role !== null && (typeof role !== 'string' || !ROLES.has(role))) throw new HttpError(400, 'role is not a known value');
  // Only an all-day event lasts several days.
  const endDay = start !== null || body.endDay == null || body.endDay === '' || body.endDay === day ? null : body.endDay;
  if (endDay !== null && (!isDate(endDay) || endDay < day)) throw new HttpError(400, 'endDay must be a date after the day');
  // Where it came from is set once, when it is made (a page that does not know it yet sends none).
  const origin = body.origin === 'teams' ? 'teams' : null;
  // The repeats that are left out (1.38). A page before 1.38 sends none: what is kept stays.
  const given = 'skip' in body;
  if (given && body.skip != null && (!Array.isArray(body.skip) || body.skip.length > 2000 || !body.skip.every(isDate))) throw new HttpError(400, 'skip must be a list of dates');
  const skipList = given && Array.isArray(body.skip) ? [...new Set(body.skip as string[])].sort() : [];
  const skip = repeat !== 'none' && skipList.length ? JSON.stringify(skipList) : null;
  const now = nowIso();
  const row = await env.DB.prepare(
    `INSERT INTO events (id, day, start_min, end_min, title, location, tag_id, repeat, until, role, end_day, origin, skip, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?11, ?12, ?13, ?14, ?10, ?10)
     ON CONFLICT (id) DO UPDATE SET day = ?2, start_min = ?3, end_min = ?4, title = ?5, location = ?6, tag_id = ?7, repeat = ?8, until = ?9, role = ?11, end_day = ?12, origin = COALESCE(origin, ?13), skip = CASE WHEN ?15 THEN ?14 ELSE skip END, updated_at = ?10, deleted_at = NULL
     RETURNING origin, skip`,
  )
    .bind(id, day, start, end, title, location, tagId, repeat, until, now, role, endDay, origin, skip, given ? 1 : 0)
    .first<{ origin: string | null; skip: string | null }>();
  await keep.run();
  return { id, day, start, end, title, location, tagId, repeat, until, role, endDay, origin: row?.origin ?? null, skip: skipOf(row?.skip) };
}

// ---------- meeting notes and achievements ----------

interface NoteRow {
  id: string;
  kind: string;
  day: string;
  title: string;
  body: string;
  tag_id: string | null;
  updated_at: string;
  /** A meeting note made from a meeting of the calendar: the id of that event, and the minute
   *  of the day it starts (migration 0014). */
  event_id: string | null;
  start_min: number | null;
}

function parseJson(value: string | null | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

const noteOut = (r: NoteRow) => ({ id: r.id, kind: r.kind, day: r.day, title: r.title, body: r.body, tagId: r.tag_id, updatedAt: r.updated_at, eventId: r.event_id ?? null, start: r.start_min ?? null });

async function putNote(env: Env, id: string, sent: Sent, mine: Record<string, unknown>) {
  const old = await env.DB.prepare('SELECT * FROM notes WHERE id = ?').bind(id).first<NoteRow>();
  const { body, keep } = await merge(env.DB, 'note', id, sent, mine, old && noteOut(old), { texts: ['body'] });
  const { kind, day } = body;
  if (typeof kind !== 'string' || !NOTE_KINDS.has(kind)) throw new HttpError(400, 'kind must be meeting or achievement');
  if (!isDate(day)) throw new HttpError(400, 'day must be a date (YYYY-MM-DD)');
  const title = text(body.title ?? '', 'title', 200);
  const noteBody = text(body.body ?? '', 'body', MAX_NOTE);
  const tagId = await liveTag(env, optionalId(body.tagId, 'tagId'));
  // The meeting the note is for (the id of an event of Google is no id of Bento: any short text),
  // and when it starts. A page that sends neither (one from before them) leaves them as they are.
  const linked = 'eventId' in body || 'start' in body;
  const eventId = body.eventId == null || body.eventId === '' ? null : text(body.eventId, 'eventId', 400);
  const start = typeof body.start === 'number' && Number.isInteger(body.start) && body.start >= 0 && body.start < 1440 ? body.start : null;
  const now = nowIso();
  const save = env.DB.prepare(
    `INSERT INTO notes (id, kind, day, title, body, tag_id, event_id, start_min, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?8, ?9, ?7, ?7)
     ON CONFLICT (id) DO UPDATE SET kind = ?2, day = ?3, title = ?4, body = ?5, tag_id = ?6, updated_at = ?7, deleted_at = NULL,
       event_id = CASE WHEN ?10 THEN ?8 ELSE event_id END, start_min = CASE WHEN ?10 THEN ?9 ELSE start_min END`,
  )
    .bind(id, kind, day, title, noteBody, tagId, now, eventId, start, linked ? 1 : 0);
  await env.DB.batch([save, keep]);
  return { id, kind, day, title, body: noteBody, tagId, updatedAt: now, ...(linked ? { eventId, start } : {}) };
}

/** A map of `meta` as this device has it now: what it changed since `base` goes in, and what
 *  another device changed meanwhile stays. */
async function editMap(env: Env, key: string, base: unknown, mine: Record<string, string>): Promise<Record<string, string>> {
  const parse = (raw: string | null) => {
    const map = parseJson(raw);
    return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, string>) : {};
  };
  return editLock(env, key, parse, (kept) => {
    const next = mergeMap(base, mine, kept);
    for (const k of Object.keys(kept)) delete kept[k];
    Object.assign(kept, next);
  });
}

/** The tags the person gave to events of Google calendars: the id of the event in Google (the
 *  same for all its repeats) -> the id of a tag. Without one, an event has the tag of its
 *  calendar. Nothing of the event itself is kept. */
async function getEventTags(env: Env): Promise<Record<string, string>> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'eventTags'").first<{ value: string }>();
  const map = parseJson(row?.value);
  return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, string>) : {};
}

async function putEventTags(env: Env, sent: Sent, body: Record<string, unknown>) {
  const given = body.tags;
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw new HttpError(400, 'tags must be an object');
  const entries = Object.entries(given as Record<string, unknown>);
  if (entries.length > 5000) throw new HttpError(400, 'too many tags of events');
  const tags: Record<string, string> = {};
  for (const [uid, tag] of entries) {
    if (!uid || uid.length > 400 || typeof tag !== 'string' || !/^[\w-]{1,64}$/.test(tag)) throw new HttpError(400, 'a tag of an event is not valid');
    tags[uid] = tag;
  }
  return { tags: await editMap(env, 'eventTags', sent.base.tags, tags) };
}

/** How the person takes part in events of Google calendars (version 1.24): the id of the event in
 *  Google -> host, active, passive or ignore. As the tags above. */
async function getEventRoles(env: Env): Promise<Record<string, string>> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'eventRoles'").first<{ value: string }>();
  const map = parseJson(row?.value);
  return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, string>) : {};
}

async function putEventRoles(env: Env, sent: Sent, body: Record<string, unknown>) {
  const given = body.roles;
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw new HttpError(400, 'roles must be an object');
  const entries = Object.entries(given as Record<string, unknown>);
  if (entries.length > 5000) throw new HttpError(400, 'too many roles of events');
  const roles: Record<string, string> = {};
  for (const [uid, role] of entries) {
    if (!uid || uid.length > 400 || typeof role !== 'string' || !ROLES.has(role)) throw new HttpError(400, 'a role of an event is not valid');
    roles[uid] = role;
  }
  return { roles: await editMap(env, 'eventRoles', sent.base.roles, roles) };
}

/** The plugins of the person (the page: lib/plugins.tsx): the order of the tabs, and the plugins
 *  that are off. Ids only: the Worker does not know which plugins a page has, and a page keeps
 *  the ids it does not know (another device may have that plugin). */
interface PluginPrefs {
  order: string[];
  off: string[];
}

async function getPlugins(env: Env): Promise<PluginPrefs> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'plugins'").first<{ value: string }>();
  const kept = parseJson(row?.value) as Partial<PluginPrefs> | null;
  const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return { order: ids(kept?.order), off: ids(kept?.off) };
}

/* The settings of the person: one record for all devices, `meta` key `prefs`, sent with /api/boot. Each setting
 * is a name ("look.theme", "journal.font") and a value the page checks; each change gets a number
 * that only grows, so a page takes the server's value only when it is newer than what it knows
 * (src/lib/prefs.ts). The Worker keeps what it is given: the page knows what a setting may be. */
interface PrefEntry {
  v: unknown;
  n: number;
  /** When it was set (ms): a change made before that, without a connection, comes too late. */
  t?: number;
}
type Prefs = Record<string, PrefEntry>;

const MAX_PREFS = 300;
const PREF_NAME = /^[a-z][\w.-]{0,59}$/i;

function parsePrefs(raw: string | null): Prefs {
  const kept = parseJson(raw ?? undefined) as Record<string, unknown> | null;
  const out: Prefs = {};
  if (!kept || typeof kept !== 'object' || Array.isArray(kept)) return out;
  for (const [name, e] of Object.entries(kept)) {
    const entry = e as Partial<PrefEntry> | null;
    if (PREF_NAME.test(name) && entry && typeof entry === 'object' && 'v' in entry && typeof entry.n === 'number') out[name] = { v: entry.v, n: entry.n, ...(typeof entry.t === 'number' ? { t: entry.t } : {}) };
  }
  return out;
}

async function getPrefs(env: Env): Promise<Prefs> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'prefs'").first<{ value: string }>();
  return parsePrefs(row?.value ?? null);
}

/** Sets the settings given, each with a new number; answers with them as kept. `ages`: how long ago
 *  (ms) one was changed; one that was changed later on another device stays as it is. */
async function putPrefs(env: Env, body: Record<string, unknown>): Promise<Prefs> {
  const set = body.set as Record<string, unknown> | undefined;
  if (!set || typeof set !== 'object' || Array.isArray(set)) throw new HttpError(400, 'set must be an object of settings');
  const names = Object.keys(set);
  if (!names.length || names.length > 100) throw new HttpError(400, 'set must have 1 to 100 settings');
  for (const name of names) {
    if (!PREF_NAME.test(name)) throw new HttpError(400, `the name of a setting is not valid: ${name.slice(0, 60)}`);
    const value = set[name];
    if (value === undefined) throw new HttpError(400, `${name} has no value`);
    if (JSON.stringify(value).length > 2000) throw new HttpError(413, `${name} is too long`);
  }
  const ages = (body.ages && typeof body.ages === 'object' ? body.ages : {}) as Record<string, unknown>;
  const now = Date.now();
  let out: Prefs = {};
  await editLock(env, 'prefs', parsePrefs, (prefs) => {
    out = {};
    let n = Math.max(0, ...Object.values(prefs).map((e) => e.n));
    for (const name of names) {
      const t = now - Math.max(0, Number(ages[name]) || 0);
      out[name] = (prefs[name]?.t ?? 0) > t && now - t > 10_000 ? prefs[name] : (prefs[name] = { v: set[name], n: ++n, t });
    }
    if (Object.keys(prefs).length > MAX_PREFS) throw new HttpError(413, 'too many settings');
  });
  return out;
}

async function putPlugins(env: Env, sent: Sent, body: Record<string, unknown>): Promise<PluginPrefs> {
  const ids = (v: unknown, name: string): string[] => {
    if (!Array.isArray(v) || v.length > 200) throw new HttpError(400, `${name} must be a list of at most 200 ids`);
    for (const x of v) if (typeof x !== 'string' || !/^[\w-]{1,40}$/.test(x)) throw new HttpError(400, `${name}: an id of a plugin is not valid`);
    return [...new Set(v as string[])];
  };
  const prefs: PluginPrefs = { order: ids(body.order, 'order'), off: ids(body.off, 'off') };
  if (sent.fields) {
    const kept = await getPlugins(env);
    if (!('order' in sent.fields) && kept.order.length) prefs.order = kept.order;
    prefs.off = mergeList(sent.base.off ?? prefs.off, prefs.off, kept.off);
  }
  await env.DB.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind('plugins', JSON.stringify(prefs)).run();
  return prefs;
}

// ---------- images ----------

async function putMedia(request: Request, env: Env, id: string) {
  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (!IMAGE_TYPES.has(type)) throw new HttpError(415, 'only PNG, JPEG, WebP and GIF images can be added');
  if (Number(request.headers.get('Content-Length') || 0) > MAX_IMAGE) throw new HttpError(413, 'the image is larger than 10 MB');
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength) throw new HttpError(400, 'the image is empty');
  if (bytes.byteLength > MAX_IMAGE) throw new HttpError(413, 'the image is larger than 10 MB');
  await env.MEDIA.put(`img/${id}`, bytes, { httpMetadata: { contentType: type } });
  return { id, size: bytes.byteLength };
}

async function getMedia(env: Env, id: string): Promise<Response> {
  const object = await env.MEDIA.get(`img/${id}`);
  if (!object) throw new HttpError(404, 'no such image');
  const type = object.httpMetadata?.contentType || '';
  return new Response(object.body, {
    headers: {
      // Only the image types that were accepted, never a type the browser could run.
      'Content-Type': IMAGE_TYPES.has(type) ? type : 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      // An image never changes under its id. private: only the browser of the signed-in person keeps it.
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  });
}

// ---------- settings ----------

interface Settings {
  logo?: string;
}

async function getSettings(env: Env): Promise<Settings> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'settings'").first<{ value: string }>();
  try {
    return row ? (JSON.parse(row.value) as Settings) : {};
  } catch {
    return {};
  }
}

async function putSettings(env: Env, body: Record<string, unknown>): Promise<Settings> {
  const settings = await getSettings(env);
  if ('logo' in body) {
    if (typeof body.logo !== 'string' || !ID_RE.test(body.logo)) throw new HttpError(400, 'logo is not a valid id');
    settings.logo = body.logo;
  }
  await env.DB.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind('settings', JSON.stringify(settings)).run();
  return settings;
}

// ---------- Google Calendar (reading only) ----------

// A calendar is linked by its "secret address in iCal format" (Google Calendar, settings of the
// calendar, Integrate calendar). Who has that address can read the calendar, so it stays here:
// it is stored in meta (not in the export or the backups) and is never sent back to the page.
// The page asks for the file through /feed and works out the events itself (src/plugins/calendar/gcal.ts);
// nothing of Google is stored, and nothing is written to Google.

interface CalendarLink {
  id: string;
  url: string;
  name: string;
  tagId: string | null;
}

/** Only files of Google Calendar: the Worker fetches no other address. */
const GCAL_RE = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]{1,200}\/(?:private-[0-9a-f]{8,64}|public)\/basic\.ics$/;
const MAX_CALENDARS = 12;

const calendarOut = (c: CalendarLink) => ({ id: c.id, name: c.name, tagId: c.tagId });

async function getCalendars(env: Env): Promise<CalendarLink[]> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'calendars'").first<{ value: string }>();
  try {
    const list = row ? (JSON.parse(row.value) as CalendarLink[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

const saveCalendars = (env: Env, list: CalendarLink[]) => env.DB.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind('calendars', JSON.stringify(list)).run();

async function fetchCalendar(url: string): Promise<Response> {
  let res: Response;
  try {
    // A redirect is not followed: the Worker asks Google Calendar only. (Workers know "follow" and "manual".)
    res = await fetch(url, { headers: { Accept: 'text/calendar' }, redirect: 'manual' });
  } catch (err) {
    console.error('Google Calendar fetch failed', err);
    throw new HttpError(502, 'Google Calendar could not be reached');
  }
  if (res.status === 404 || res.status === 403) throw new HttpError(502, 'Google does not give this calendar: its secret address may have been reset');
  if (!res.ok) throw new HttpError(502, `Google Calendar answered ${res.status}`);
  return res;
}

async function addCalendar(env: Env, body: Record<string, unknown>) {
  const url = typeof body.url === 'string' ? body.url.trim().replace(/^webcal:/i, 'https:') : '';
  if (!GCAL_RE.test(url)) throw new HttpError(400, 'this is not a secret iCal address of Google Calendar (it starts with https://calendar.google.com/calendar/ical/ and ends with basic.ics)');
  const list = await getCalendars(env);
  if (list.some((c) => c.url === url)) throw new HttpError(400, 'this calendar is already linked');
  if (list.length >= MAX_CALENDARS) throw new HttpError(400, `at most ${MAX_CALENDARS} calendars can be linked`);
  const file = await (await fetchCalendar(url)).text();
  if (!file.startsWith('BEGIN:VCALENDAR')) throw new HttpError(502, 'Google did not give a calendar for this address');
  const name = (file.match(/^X-WR-CALNAME:(.*)$/m)?.[1] ?? '').replace(/\\([,;\\])/g, '$1').trim().slice(0, 80);
  const link: CalendarLink = { id: crypto.randomUUID(), url, name: name || 'Google Calendar', tagId: null };
  await saveCalendars(env, [...list, link]);
  return calendarOut(link);
}

async function putCalendar(env: Env, id: string, body: Record<string, unknown>) {
  const list = await getCalendars(env);
  const link = list.find((c) => c.id === id);
  if (!link) throw new HttpError(404, 'no such calendar');
  if ('tagId' in body) link.tagId = optionalId(body.tagId, 'tagId');
  if ('name' in body) link.name = text(body.name, 'name', 80, 1).trim();
  await saveCalendars(env, list);
  return calendarOut(link);
}

async function calendarFeed(env: Env, id: string): Promise<Response> {
  const link = (await getCalendars(env)).find((c) => c.id === id);
  if (!link) throw new HttpError(404, 'no such calendar');
  const res = await fetchCalendar(link.url);
  return new Response(res.body, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' } });
}

// ---------- journal ----------

/* The journal (the page: src/plugins/journal): a free text for each day, behind a PIN of four
 * numbers when the person sets one.
 *
 * The lock is here, not in the page: while a PIN is set, the text of a day is given and taken
 * only with a key that the right PIN (or a device that was let in, by its fingerprint) gets,
 * and the page keeps that key in memory only. Four numbers are 10,000 PINs, so the hash is not
 * what protects it: the count of wrong ones is. Five wrong PINs make everyone wait a minute, the
 * next five 5 minutes, then 15. A forgotten PIN is set anew after a fresh sign-in to Bento
 * (`reset`); the text is never lost with it. It is no encryption: the nightly copy and the
 * database hold the text as they hold everything else. */

interface JournalMeta {
  /** The PIN as PBKDF2 with this salt (both hex); null: no lock. */
  pin: { salt: string; hash: string } | null;
  /** Wrong PINs since the last right one or the last wait; the waits in a row; no PIN before `until` (ms). */
  fails: number;
  waits: number;
  until: number;
  /** The open doors: the hash of each key, and when it ends (ms). */
  sessions: { h: string; exp: number }[];
  /** The devices that open the journal without the PIN (a fingerprint on the phone): the hash of
   *  the secret each one keeps. They go with every change of the PIN. */
  devices: { id: string; h: string; at: string }[];
  /** Short tickets for the download of the journal as text. */
  tickets: { h: string; exp: number }[];
  /** The journal is in Export everything (off at first). The nightly copy always has it. */
  inExport: boolean;
  /** When Forgot PIN was asked (ms): a sign-in after it may set a new PIN for a while. */
  resetAt: number;
}

const PIN_RE = /^\d{4}$/;
const PIN_TRIES = 5;
/** Seconds to wait after five wrong PINs: the first time, the second, then always. */
const PIN_WAITS = [60, 300, 900];
const JOURNAL_KEY = 'X-Journal-Key';
const JOURNAL_OPEN_MS = 12 * 60 * 60 * 1000;
const JOURNAL_RESET_MS = 15 * 60 * 1000;
const JOURNAL_TICKET_MS = 60 * 1000;
const MAX_JOURNAL = 200_000;

const toHex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n: number) => toHex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (value: string) => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));

/** Constant-time equality for equal-length hex digests. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function pinHash(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  // (100,000: the most a Worker allows.)
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100_000 }, key, 256);
  return toHex(new Uint8Array(bits));
}

function parseJournal(raw: string | null | undefined): JournalMeta {
  const kept = (parseJson(raw) ?? {}) as Partial<JournalMeta>;
  const now = Date.now();
  const live = <T extends { exp: number }>(list: unknown): T[] => (Array.isArray(list) ? (list as T[]).filter((x) => x && typeof x.exp === 'number' && x.exp > now) : []);
  return {
    pin: kept.pin && typeof kept.pin.salt === 'string' && typeof kept.pin.hash === 'string' ? kept.pin : null,
    fails: Number(kept.fails) || 0,
    waits: Number(kept.waits) || 0,
    until: Number(kept.until) || 0,
    sessions: live(kept.sessions),
    devices: Array.isArray(kept.devices) ? kept.devices : [],
    tickets: live(kept.tickets),
    inExport: kept.inExport === true,
    resetAt: Number(kept.resetAt) || 0,
  };
}

async function getJournal(env: Env): Promise<JournalMeta> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'journal'").first<{ value: string }>();
  return parseJournal(row?.value);
}

/** Change a lock (a value of `meta`) from what it is at that moment: read, changed, and written
 *  only when nothing else wrote it meanwhile, else once more (compare-and-swap). A request never
 *  writes back what it read at its start: until 1.101 a lock, Forgot PIN or a setting that ran next
 *  to a wrong PIN took that try out of the count, and of two devices that opened at the same
 *  moment one was shut out. Gives the lock as it is now. */
async function editLock<T extends object>(env: Env, key: string, parse: (raw: string | null) => T, change: (lock: T) => void): Promise<T> {
  for (let attempt = 0; attempt < 30; attempt++) {
    const raw = (await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? null;
    const next = parse(raw);
    change(next);
    const value = JSON.stringify(next);
    if (value === raw) return next;
    const won =
      raw === null
        ? await env.DB.prepare('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO NOTHING RETURNING 1 AS ok').bind(key, value).first()
        : await env.DB.prepare('UPDATE meta SET value = ?1 WHERE key = ?2 AND value = ?3 RETURNING 1 AS ok').bind(value, key, raw).first();
    if (won) return next;
  }
  throw new HttpError(503, 'Bento is busy: try again in a moment');
}

const editJournal = (env: Env, change: (meta: JournalMeta) => void) => editLock(env, 'journal', parseJournal, change);

/** Is the journal open for this request: no PIN is set, or it has the key of an open door. */
async function journalOpen(request: Request, meta: JournalMeta): Promise<boolean> {
  if (!meta.pin) return true;
  const key = request.headers.get(JOURNAL_KEY);
  if (!key || !/^[0-9a-f]{64}$/.test(key)) return false;
  const h = await sha256(key);
  return meta.sessions.some((s) => sameHex(s.h, h));
}

/** A new open door: its key (the page keeps it in memory only), and what puts it into a lock. */
async function newDoor(): Promise<{ key: string; into: (lock: PinLock) => void }> {
  const key = randomHex(32);
  const h = await sha256(key);
  return { key, into: (lock) => (lock.sessions = [...lock.sessions.slice(-19), { h, exp: Date.now() + JOURNAL_OPEN_MS }]) };
}

/** The same PIN (or none) as when it was checked: it may have been changed on another device since. */
const samePin = (a: PinLock, b: PinLock) => (a.pin?.hash ?? '') === (b.pin?.hash ?? '');
const PIN_MOVED = 'The PIN was changed on another device just now. Try again.';

/** The count of wrong PINs and the wait are over. */
function clearCount(lock: PinLock): void {
  lock.fails = 0;
  lock.waits = 0;
  lock.until = 0;
}

/** Check a PIN atomically against `meta[key]`: reserves the try in D1 BEFORE running PBKDF2
 *  (compare-and-swap on the stored JSON), so concurrent requests cannot all read the same counter
 *  and bypass the 5-try lockout. Null: right PIN (the count is cleared, and `meta` is the lock as
 *  it is now). Else the 429, 400 or 401 answer to send. */
async function checkPin<T extends PinLock>(env: Env, key: string, meta: T, parse: (raw: string | null) => T, pin: unknown): Promise<Response | null> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const row = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>();
    const raw = row?.value ?? null;
    const cur = parse(raw);
    const now = Date.now();
    if (cur.until > now) return json(429, { error: 'wait', wait: Math.ceil((cur.until - now) / 1000) });
    if (typeof pin !== 'string' || !PIN_RE.test(pin)) return json(400, { error: 'the PIN is four numbers' });
    if (!cur.pin || raw === null) {
      Object.assign(meta, cur);
      return null;
    }
    const charged: T = { ...cur, fails: cur.fails + 1 };
    let wait = 0;
    if (charged.fails >= PIN_TRIES) {
      wait = PIN_WAITS[Math.min(charged.waits, PIN_WAITS.length - 1)];
      charged.waits += 1;
      charged.fails = 0;
      charged.until = now + wait * 1000;
    }
    const won = await env.DB.prepare('UPDATE meta SET value = ?1 WHERE key = ?2 AND value = ?3 RETURNING 1 AS ok').bind(JSON.stringify(charged), key, raw).first();
    if (!won) continue;
    if (sameHex(await pinHash(pin, cur.pin.salt), cur.pin.hash)) {
      Object.assign(meta, await editLock(env, key, parse, clearCount));
      return null;
    }
    return json(401, { error: 'wrong PIN', left: wait ? 0 : PIN_TRIES - charged.fails, wait });
  }
  return json(429, { error: 'wait', wait: 1 });
}

/** Is this the PIN? Null: yes. Else the answer to send: wait (429), or wrong (401) with the
 *  tries that are left and the wait that starts. The count is kept atomically either way. */
const wrongPin = (env: Env, meta: JournalMeta, pin: unknown): Promise<Response | null> => checkPin(env, 'journal', meta, parseJournal, pin);

/** When this sign-in to Bento was made (ms). Local development has none: now. */
async function signedInAt(request: Request, env: Env): Promise<number> {
  if (typeof env.LOCAL === 'function') return env.LOCAL().device ? 0 : env.LOCAL().proven;
  if (isDev(request, env)) return Date.now();
  const claims = await verifier!.verify(request.headers.get(ACCESS_HEADER));
  return typeof claims.iat === 'number' ? claims.iat * 1000 : 0;
}

const JOURNAL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const JOURNAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The whole journal as one text: each day under its date, the oldest first. */
async function journalText(env: Env): Promise<string> {
  const rows = await env.DB.prepare('SELECT day, body FROM journal ORDER BY day').all<{ day: string; body: string }>();
  return rows.results
    .map((r) => {
      const d = new Date(`${r.day}T00:00:00Z`);
      return `${JOURNAL_DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${JOURNAL_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}\r\n\r\n${r.body.trim().replace(/\r?\n/g, '\r\n')}\r\n`;
    })
    .join('\r\n\r\n');
}

async function writeJournal(env: Env, day: string, body: string): Promise<string> {
  const now = nowIso();
  // A day with no text has no row.
  if (!body.trim()) await env.DB.prepare('DELETE FROM journal WHERE day = ?').bind(day).run();
  else await env.DB.prepare('INSERT INTO journal (day, body, created_at, updated_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT(day) DO UPDATE SET body = ?2, updated_at = ?3').bind(day, body, now).run();
  return now;
}
const journalDay = async (env: Env, day: string): Promise<string> => (await env.DB.prepare('SELECT body FROM journal WHERE day = ?').bind(day).first<{ body: string }>())?.body ?? '';

async function writeCycle(env: Env, sent: Sent, day: string, mine: { period: boolean; migraine: boolean }) {
  // A day that has not come has neither. (A day of slack: the clock of the person is not the server's.)
  if ((mine.period || mine.migraine) && day > addDays(nowIso().slice(0, 10), 1)) throw new HttpError(400, 'that day has not come yet');
  const old = await env.DB.prepare('SELECT period, migraine FROM cycle_days WHERE day = ?').bind(day).first<{ period: number; migraine: number }>();
  const { body, keep } = await merge(env.DB, 'cycle', day, sent, mine, { period: !!old?.period, migraine: !!old?.migraine });
  const period = body.period === true;
  const migraine = body.migraine === true;
  await env.DB.batch([
    // A day with neither has no row.
    !period && !migraine
      ? env.DB.prepare('DELETE FROM cycle_days WHERE day = ?').bind(day)
      : env.DB.prepare('INSERT INTO cycle_days (day, period, migraine, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(day) DO UPDATE SET period = ?2, migraine = ?3, updated_at = ?4').bind(day, period ? 1 : 0, migraine ? 1 : 0, nowIso()),
    keep,
  ]);
  return { period, migraine };
}

/** The key of this server for what is sealed on a device (seal.ts). Made once. */
async function sealKey(env: Env): Promise<SealKey> {
  const read = async () => parseJson((await env.DB.prepare("SELECT value FROM meta WHERE key = 'seal'").first<{ value: string }>())?.value) as SealKey | null;
  const kept = await read();
  if (kept?.pub) return kept;
  await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('seal', ?1) ON CONFLICT(key) DO NOTHING").bind(JSON.stringify(await newSealKey())).run();
  return (await read())!;
}

/** Something of the journal or of Health that was written while there was no connection. It needs no
 *  open door: it only adds, and the answer says nothing of what is there. */
async function handleSealed(request: Request, env: Env, what: string): Promise<Response> {
  const body = await readJson(request);
  const sent = sentOf(request);
  const box = body.box as Partial<Box> | undefined;
  const said = box && typeof box.k === 'string' && typeof box.iv === 'string' && typeof box.d === 'string' ? await openBox(await sealKey(env), box as Box) : null;
  if (!said || !isDate(said.day)) throw new HttpError(400, 'this was not sealed for this server');
  const day = said.day;
  if (what === 'cycle') {
    const fields = (['period', 'migraine'] as const).filter((f) => typeof said[f] === 'boolean');
    await writeCycle(env, { ...sent, fields: Object.fromEntries(fields.map((f) => [f, sent.at])) }, day, { period: said.period === true, migraine: said.migraine === true });
    return json(200, { ok: true });
  }
  const mine = text(said.body, 'body', MAX_JOURNAL);
  const theirs = await journalDay(env, day);
  let next: string;
  if (Array.isArray(said.was)) {
    // Written on a locked page, without seeing the day: it goes after what is there. `was`: what
    // came of the same writing before.
    const before = (said.was as unknown[]).filter((w): w is string => typeof w === 'string' && !!w.trim() && theirs.includes(w)).sort((a, b) => b.length - a.length)[0];
    next = before ? theirs.replace(before, () => mine) : theirs.includes(mine) ? theirs : theirs.trim() ? `${theirs.trimEnd()}\n\n${mine}` : mine;
  } else {
    const m = await merge(env.DB, 'journal', day, { ...sent, fields: { body: sent.at }, base: { body: said.base ?? '' } }, { body: mine }, { body: theirs }, { texts: ['body'] });
    next = String(m.body.body);
    await m.keep.run();
  }
  if (next !== theirs) await writeJournal(env, day, next.slice(0, MAX_JOURNAL));
  return json(200, { ok: true });
}

async function handleJournal(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method;
  const meta = await getJournal(env);
  const locked = () => json(423, { error: 'the journal is locked' });

  // What a page may know of a locked journal: that it is locked, how long a wait still is, and
  // whether a day has a text (the reminder to write asks that; never the text).
  if (path === '/api/journal/state' && method === 'GET') {
    const day = url.searchParams.get('day');
    const wrote = isDate(day) ? !!(await env.DB.prepare('SELECT 1 AS x FROM journal WHERE day = ?').bind(day).first()) : false;
    return json(200, { pin: !!meta.pin, open: await journalOpen(request, meta), wait: Math.max(0, Math.ceil((meta.until - Date.now()) / 1000)), wrote, inExport: meta.inExport, devices: meta.devices.map((d) => d.id) });
  }

  if (path === '/api/journal/unlock' && method === 'POST') {
    const body = await readJson(request);
    if (!meta.pin) return json(200, { key: null });
    if (typeof body.device === 'string') {
      // A device that was let in (its fingerprint gave the secret it keeps).
      const h = typeof body.secret === 'string' ? await sha256(body.secret) : '';
      if (!meta.devices.some((d) => d.id === body.device && sameHex(d.h, h))) return json(401, { error: 'this device does not open the journal any more', device: false });
    } else {
      const wrong = await wrongPin(env, meta, body.pin);
      if (wrong) return wrong;
      // check: verify the current PIN (Change PIN step 0) without creating an open session.
      if (body.check === true) return json(200, { key: null });
    }
    const door = await newDoor();
    await editJournal(env, (m) => samePin(m, meta) && door.into(m));
    return json(200, { key: door.key });
  }

  if (path === '/api/journal/lock' && method === 'POST') {
    const key = request.headers.get(JOURNAL_KEY);
    if (key) {
      const h = await sha256(key);
      await editJournal(env, (m) => (m.sessions = m.sessions.filter((s) => s.h !== h)));
    }
    return json(200, { ok: true });
  }

  // Forgot PIN: from now on, for a while, a sign-in to Bento that is newer than this may set a
  // new PIN. The page then signs the person out (/cdn-cgi/access/logout: Access ends the session
  // of all its applications, so the sign-in is really made again, and returnTo brings the person
  // back). Local development has no sign-in: there the new PIN is set at once.
  if (path === '/api/journal/reset' && method === 'POST') {
    const how = askAnew(request, env);
    await editJournal(env, (m) => (m.resetAt = Date.now()));
    return how;
  }

  // Set a PIN (none yet), change it or turn the lock off (pin: null), each with the PIN there is
  // (`current`), or after Forgot PIN and a new sign-in (`reset`). Every open door and every
  // device goes with the old PIN.
  if (path === '/api/journal/pin' && method === 'PUT') {
    const body = await readJson(request);
    if (meta.pin) {
      if (body.reset === true) {
        const now = Date.now();
        const fresh = meta.resetAt > 0 && now - meta.resetAt < JOURNAL_RESET_MS && (await signedInAt(request, env)) >= meta.resetAt - 2000;
        if (!fresh) return json(403, { error: 'sign in to Bento again first', reset: false });
      } else {
        const wrong = await wrongPin(env, meta, body.current);
        if (wrong) return wrong;
      }
    }
    const anew = (m: JournalMeta, pin: JournalMeta['pin']) => {
      if (!samePin(m, meta)) throw new HttpError(409, PIN_MOVED);
      m.pin = pin;
      m.sessions = [];
      m.devices = [];
      m.tickets = [];
      m.resetAt = 0;
      clearCount(m);
    };
    if (body.pin === null) {
      await editJournal(env, (m) => anew(m, null));
      return json(200, { pin: false, key: null });
    }
    if (typeof body.pin !== 'string' || !PIN_RE.test(body.pin)) throw new HttpError(400, 'the PIN is four numbers');
    const salt = randomHex(16);
    const pin = { salt, hash: await pinHash(body.pin, salt) };
    const door = await newDoor();
    await editJournal(env, (m) => {
      anew(m, pin);
      door.into(m);
    });
    return json(200, { pin: true, key: door.key });
  }

  // Forget a device (the fingerprint is turned off there): that only closes a way in.
  const device = path.match(/^\/api\/journal\/devices\/([\w-]{1,64})$/);
  if (device && method === 'DELETE') {
    await editJournal(env, (m) => (m.devices = m.devices.filter((d) => d.id !== device[1])));
    return json(200, { ok: true });
  }

  // The download of the journal as text, by a ticket of a minute (below): a link cannot carry
  // the key, and the apps fetch a download a second time themselves.
  if (path === '/api/journal/export.txt' && method === 'GET') {
    const t = url.searchParams.get('t') || '';
    const h = /^[0-9a-f]{64}$/.test(t) ? await sha256(t) : '';
    if (!meta.tickets.some((x) => x.h === h)) return json(403, { error: 'the download has expired: ask for it again' });
    return new Response(await journalText(env), {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="bento-journal-${nowIso().slice(0, 10)}.txt"`, 'Cache-Control': 'no-store' },
    });
  }

  // The text of the days goes only through an open door.
  const open = await journalOpen(request, meta);

  if (path === '/api/journal' && method === 'GET') {
    if (!open) return locked();
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (!isDate(from) || !isDate(to) || to < from || to > addDays(from, 62)) throw new HttpError(400, 'from and to must be dates, at most two months apart');
    const rows = await env.DB.prepare('SELECT day, body, updated_at FROM journal WHERE day BETWEEN ?1 AND ?2 ORDER BY day').bind(from, to).all<{ day: string; body: string; updated_at: string }>();
    return json(200, { days: rows.results.map((r) => ({ day: r.day, body: r.body, updatedAt: r.updated_at })) });
  }

  const dayMatch = path.match(/^\/api\/journal\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (dayMatch && method === 'PUT') {
    if (!open) return locked();
    const day = dayMatch[1];
    if (!isDate(day)) throw new HttpError(400, 'not a date');
    const said = await readJson(request);
    const m = await merge(env.DB, 'journal', day, sentOf(request, said), { body: text(said.body, 'body', MAX_JOURNAL) }, { body: await journalDay(env, day) }, { texts: ['body'] });
    const body = String(m.body.body).slice(0, MAX_JOURNAL);
    const now = await writeJournal(env, day, body);
    await m.keep.run();
    return json(200, { day, body: body.trim() ? body : '', updatedAt: now });
  }

  // Let this device in without the PIN (the fingerprint of the phone guards the secret there):
  // from an open journal, or with the PIN (Settings, where the journal is locked most of the time).
  if (path === '/api/journal/devices' && method === 'POST') {
    if (!meta.pin) throw new HttpError(400, 'the journal has no PIN');
    if (!open) {
      const wrong = await wrongPin(env, meta, (await readJson(request)).pin);
      if (wrong) return wrong;
    }
    const id = randomHex(8);
    const secret = randomHex(32);
    const h = await sha256(secret);
    await editJournal(env, (m) => samePin(m, meta) && (m.devices = [...m.devices.slice(-9), { id, h, at: nowIso() }]));
    return json(200, { id, secret });
  }

  // What puts the journal elsewhere or ends it asks for the PIN itself, whether the journal is
  // open or not (Settings: Export as text, Delete journal, The journal in Export).
  const withPin = async (): Promise<Response | null> => {
    if (!meta.pin) return null;
    return wrongPin(env, meta, (await readJson(request)).pin);
  };

  if (path === '/api/journal/in-export' && method === 'PUT') {
    const body = await readJson(request);
    if (body.on === true && meta.pin) {
      const wrong = await wrongPin(env, meta, body.pin);
      if (wrong) return wrong;
    }
    const on = body.on === true;
    await editJournal(env, (m) => (m.inExport = on));
    return json(200, { inExport: on });
  }

  if (path === '/api/journal/ticket' && method === 'POST') {
    const wrong = await withPin();
    if (wrong) return wrong;
    const ticket = randomHex(32);
    const h = await sha256(ticket);
    await editJournal(env, (m) => (m.tickets = [...m.tickets.slice(-4), { h, exp: Date.now() + JOURNAL_TICKET_MS }]));
    return json(200, { ticket });
  }

  if (path === '/api/journal/delete' && method === 'POST') {
    const wrong = await withPin();
    if (wrong) return wrong;
    await env.DB.prepare('DELETE FROM journal').run();
    return json(200, { ok: true });
  }

  throw new HttpError(404, 'no such API route');
}

// ---------- cycle ----------

/* Health (the page: src/plugins/cycle): for each day whether it was a period day and whether it
 * had a migraine, and from the period days an estimate of the next period. Nothing else is kept.
 *
 * Its lock is as the journal's, with a PIN of its own (either plugin may be off,
 * so neither leans on the other): while a PIN is set, the days are given and taken only with the
 * key of an open door (X-Cycle-Key), the count of wrong PINs is what guards it, and a forgotten
 * PIN is set anew after a fresh sign-in. No fingerprint and no download yet. The estimate is made
 * here and nowhere else: the page and the notification "Period is near" both ask for it. */

/** A lock by a PIN of four numbers, as one value of `meta` keeps it. */
interface PinLock {
  /** The PIN as PBKDF2 with this salt (both hex); null: no lock. */
  pin: { salt: string; hash: string } | null;
  /** Wrong PINs since the last right one or the last wait; the waits in a row; no PIN before `until` (ms). */
  fails: number;
  waits: number;
  until: number;
  /** The open doors: the hash of each key, and when it ends (ms). */
  sessions: { h: string; exp: number }[];
  /** When Forgot PIN was asked (ms): a sign-in after it may set a new PIN for a while. */
  resetAt: number;
}

interface CycleMeta extends PinLock {
  /** Health is in Export everything (off at first). The nightly copy always has it. */
  inExport: boolean;
  /** The usual length of a cycle in days: the estimate goes by it until two cycles are logged. */
  usual: number;
  /** The halves that are tracked. One that is off keeps what was logged. */
  period: boolean;
  migraine: boolean;
}

const CYCLE_KEY = 'X-Cycle-Key';
const CYCLE_USUAL = 28;
const CYCLE_USUAL_MIN = 20;
const CYCLE_USUAL_MAX = 45;
/** How long a period is taken to be until one is over. */
const PERIOD_USUAL = 5;

function parseCycle(raw: string | null | undefined): CycleMeta {
  const kept = (parseJson(raw) ?? {}) as Partial<CycleMeta>;
  const now = Date.now();
  const usual = Math.round(Number(kept.usual));
  return {
    pin: kept.pin && typeof kept.pin.salt === 'string' && typeof kept.pin.hash === 'string' ? kept.pin : null,
    fails: Number(kept.fails) || 0,
    waits: Number(kept.waits) || 0,
    until: Number(kept.until) || 0,
    sessions: Array.isArray(kept.sessions) ? kept.sessions.filter((x) => x && typeof x.exp === 'number' && x.exp > now) : [],
    resetAt: Number(kept.resetAt) || 0,
    inExport: kept.inExport === true,
    usual: usual >= CYCLE_USUAL_MIN && usual <= CYCLE_USUAL_MAX ? usual : CYCLE_USUAL,
    period: kept.period !== false,
    migraine: kept.migraine !== false,
  };
}

async function getCycle(env: Env): Promise<CycleMeta> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'cycle'").first<{ value: string }>();
  return parseCycle(row?.value);
}

const editCycle = (env: Env, change: (meta: CycleMeta) => void) => editLock(env, 'cycle', parseCycle, change);

/** Is this lock open for the request: no PIN is set, or its header has the key of an open door. */
async function doorOpen(request: Request, header: string, lock: PinLock): Promise<boolean> {
  if (!lock.pin) return true;
  const key = request.headers.get(header);
  if (!key || !/^[0-9a-f]{64}$/.test(key)) return false;
  const h = await sha256(key);
  return lock.sessions.some((s) => sameHex(s.h, h));
}

/** Is this the PIN of the lock? Null: yes. Else the answer to send: wait (429), or wrong (401)
 *  with the tries that are left and the wait that starts. The count is kept atomically either way. */
const pinWrong = (env: Env, meta: CycleMeta, pin: unknown): Promise<Response | null> => checkPin(env, 'cycle', meta, parseCycle, pin);

const daysApart = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

interface CycleEstimate {
  /** The first day of the next period, as it is likely (it may be before today: late). Null: no
   *  period was logged, or the last one is too long ago to go by. */
  next: string | null;
  /** The length of a cycle and of a period in days that the estimate goes by. */
  cycle: number;
  period: number;
  /** The cycle is the person's own (two cycles were logged), not the usual one of Settings. */
  own: boolean;
  /** The first day of the period of now or of the last one: the day of the cycle counts from it. */
  start: string | null;
  /** The days that are likely period days: the rest of a period that runs, and the next one. */
  likely: string[];
}

/** The estimate from the period days (sorted, the oldest first). A period is a run of period
 *  days; one or two days without between two of them are still the same period (a day that was
 *  not logged). A cycle is from one first day to the next: the last six count, and one of under
 *  15 or over 60 days does not (months that were not logged). */
function cycleEstimate(days: string[], today: string, usual: number): CycleEstimate {
  const runs: { first: string; last: string }[] = [];
  for (const day of days) {
    const run = runs[runs.length - 1];
    if (run && daysApart(run.last, day) <= 3) run.last = day;
    else runs.push({ first: day, last: day });
  }
  const lens: number[] = [];
  for (let i = 1; i < runs.length; i++) {
    const n = daysApart(runs[i - 1].first, runs[i].first);
    if (n >= 15 && n <= 60) lens.push(n);
  }
  const own = lens.length >= 2;
  const cycle = own ? Math.round(mean(lens.slice(-6))) : usual;
  const now = runs[runs.length - 1];
  // A period runs while today or yesterday was one of its days.
  const running = !!now && daysApart(now.last, today) <= 1;
  const over = runs.filter((r) => !(running && r === now)).slice(-6);
  const period = over.length ? Math.max(1, Math.min(10, Math.round(mean(over.map((r) => daysApart(r.first, r.last) + 1))))) : PERIOD_USUAL;
  // No period yet, or the last one began so long ago that the next one cannot be told from it.
  if (!now || daysApart(now.first, today) > cycle + 30) return { next: null, cycle, period, own, start: null, likely: [] };
  const next = addDays(now.first, cycle);
  const likely: string[] = [];
  if (running) for (let d = now.last < today ? today : addDays(now.last, 1); d <= addDays(now.first, period - 1); d = addDays(d, 1)) likely.push(d);
  // A period that should have come is likely from today on.
  const from = next < today ? today : next;
  if (!(running && next <= today)) for (let i = 0; i < period; i++) likely.push(addDays(from, i));
  return { next, cycle, period, own, start: now.first, likely };
}

async function handleCycle(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method;
  const meta = await getCycle(env);
  const locked = () => json(423, { error: 'Health is locked' });
  const estimate = async (today: unknown): Promise<CycleEstimate | null> => {
    if (!meta.period) return null;
    const rows = await env.DB.prepare('SELECT day FROM cycle_days WHERE period = 1 ORDER BY day').all<{ day: string }>();
    return cycleEstimate(
      rows.results.map((r) => r.day),
      isDate(today) ? today : nowIso().slice(0, 10),
      meta.usual,
    );
  };

  // What a page may know while Health is locked: that it is locked, how long a wait still is, its
  // settings, and (asked with today, by the notification "Period is near") in how many days the
  // next period is likely. Never a day.
  if (path === '/api/cycle/state' && method === 'GET') {
    const today = url.searchParams.get('today');
    const est = isDate(today) ? await estimate(today) : null;
    return json(200, {
      pin: !!meta.pin,
      open: await doorOpen(request, CYCLE_KEY, meta),
      wait: Math.max(0, Math.ceil((meta.until - Date.now()) / 1000)),
      inExport: meta.inExport,
      usual: meta.usual,
      period: meta.period,
      migraine: meta.migraine,
      due: est?.next && isDate(today) ? daysApart(today, est.next) : null,
    });
  }

  if (path === '/api/cycle/unlock' && method === 'POST') {
    if (!meta.pin) return json(200, { key: null });
    const body = await readJson(request);
    const wrong = await pinWrong(env, meta, body.pin);
    if (wrong) return wrong;
    if (body.check === true) return json(200, { key: null });
    const door = await newDoor();
    await editCycle(env, (m) => samePin(m, meta) && door.into(m));
    return json(200, { key: door.key });
  }

  if (path === '/api/cycle/lock' && method === 'POST') {
    const key = request.headers.get(CYCLE_KEY);
    if (key) {
      const h = await sha256(key);
      await editCycle(env, (m) => (m.sessions = m.sessions.filter((s) => s.h !== h)));
    }
    return json(200, { ok: true });
  }

  // Forgot PIN, as the journal has it: a sign-in to Bento that is newer than this may set a new
  // PIN for a while. Local development has no sign-in: there the new PIN is set at once.
  if (path === '/api/cycle/reset' && method === 'POST') {
    const how = askAnew(request, env);
    await editCycle(env, (m) => (m.resetAt = Date.now()));
    return how;
  }

  // Set a PIN (none yet), change it or turn the lock off (pin: null), each with the PIN there is
  // (`current`), or after Forgot PIN and a new sign-in (`reset`). Every open door goes with the old PIN.
  if (path === '/api/cycle/pin' && method === 'PUT') {
    const body = await readJson(request);
    if (meta.pin) {
      if (body.reset === true) {
        const fresh = meta.resetAt > 0 && Date.now() - meta.resetAt < JOURNAL_RESET_MS && (await signedInAt(request, env)) >= meta.resetAt - 2000;
        if (!fresh) return json(403, { error: 'sign in to Bento again first', reset: false });
      } else {
        const wrong = await pinWrong(env, meta, body.current);
        if (wrong) return wrong;
      }
    }
    const anew = (m: CycleMeta, pin: CycleMeta['pin']) => {
      if (!samePin(m, meta)) throw new HttpError(409, PIN_MOVED);
      m.pin = pin;
      m.sessions = [];
      m.resetAt = 0;
      clearCount(m);
    };
    if (body.pin === null) {
      await editCycle(env, (m) => anew(m, null));
      return json(200, { pin: false, key: null });
    }
    if (typeof body.pin !== 'string' || !PIN_RE.test(body.pin)) throw new HttpError(400, 'the PIN is four numbers');
    const salt = randomHex(16);
    const pin = { salt, hash: await pinHash(body.pin, salt) };
    const door = await newDoor();
    await editCycle(env, (m) => {
      anew(m, pin);
      door.into(m);
    });
    return json(200, { pin: true, key: door.key });
  }

  // Its settings (Settings, Plugins, Health): nothing of a day, so they need no open door.
  if (path === '/api/cycle/settings' && method === 'PUT') {
    const body = await readJson(request);
    const usual = body.usual === undefined ? null : Math.round(Number(body.usual));
    if (usual !== null && !(usual >= CYCLE_USUAL_MIN && usual <= CYCLE_USUAL_MAX)) throw new HttpError(400, `a cycle is ${CYCLE_USUAL_MIN} to ${CYCLE_USUAL_MAX} days`);
    const now = await editCycle(env, (m) => {
      if (usual !== null) m.usual = usual;
      if (typeof body.period === 'boolean') m.period = body.period;
      if (typeof body.migraine === 'boolean') m.migraine = body.migraine;
      // One half at least is tracked.
      if (!m.period && !m.migraine) throw new HttpError(400, 'one of the two stays on');
    });
    return json(200, { usual: now.usual, period: now.period, migraine: now.migraine });
  }

  if (path === '/api/cycle/in-export' && method === 'PUT') {
    const body = await readJson(request);
    if (body.on === true && meta.pin) {
      const wrong = await pinWrong(env, meta, body.pin);
      if (wrong) return wrong;
    }
    const on = body.on === true;
    await editCycle(env, (m) => (m.inExport = on));
    return json(200, { inExport: on });
  }

  // What ends it asks for the PIN itself, open or not (Settings, where it is locked most of the time).
  if (path === '/api/cycle/delete' && method === 'POST') {
    if (meta.pin) {
      const wrong = await pinWrong(env, meta, (await readJson(request)).pin);
      if (wrong) return wrong;
    }
    await env.DB.prepare('DELETE FROM cycle_days').run();
    return json(200, { ok: true });
  }

  // The days go only through an open door.
  const open = await doorOpen(request, CYCLE_KEY, meta);

  if (path === '/api/cycle' && method === 'GET') {
    if (!open) return locked();
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (!isDate(from) || !isDate(to) || to < from || to > addDays(from, 62)) throw new HttpError(400, 'from and to must be dates, at most two months apart');
    const rows = await env.DB.prepare('SELECT day, period, migraine FROM cycle_days WHERE day BETWEEN ?1 AND ?2 ORDER BY day').bind(from, to).all<{ day: string; period: number; migraine: number }>();
    return json(200, { days: rows.results.map((r) => ({ day: r.day, period: !!r.period, migraine: !!r.migraine })), est: await estimate(url.searchParams.get('today')) });
  }

  const dayMatch = path.match(/^\/api\/cycle\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (dayMatch && method === 'PUT') {
    if (!open) return locked();
    const day = dayMatch[1];
    if (!isDate(day)) throw new HttpError(400, 'not a date');
    const body = await readJson(request);
    const sent = sentOf(request, body);
    const { period, migraine } = await writeCycle(env, sent, day, { period: body.period === true, migraine: body.migraine === true });
    return json(200, { day, period, migraine, est: await estimate(body.today) });
  }

  throw new HttpError(404, 'no such API route');
}

// ---------- canvas ----------

/* The plugin Canvas (the page: src/plugins/canvas): canvases with things on them, groups of
 * canvases, and the tray. A thing on a canvas is a row of its own, so a save sends only what
 * changed and two devices never write over each other's things; of one thing the last save wins.
 *
 * A canvas can be locked. The lock is one PIN for the plugin (meta, key 'canvas'), made as the one
 * of Health: a locked canvas gives its name, its group and its tag, and nothing of what is on it
 * (its card has no picture and the search does not look into it), until the door is open. Its
 * pictures are images of /api/media: only who knows their random ids can ask for them, and the ids
 * come with the canvas. The tray has no lock. */

interface CanvasMeta extends PinLock {
  /** Locked canvases are in Export everything (off at first). The nightly copy always has them. */
  inExport: boolean;
}

const CANVAS_KEY = 'X-Canvas-Key';
const CANVAS_TYPES = new Set(['image', 'text', 'sticky', 'shape', 'pen', 'arrow', 'frame', 'link']);
/** One thing, one save, what a card draws and the words of a canvas, in characters. */
const CANVAS_ITEM_MAX = 400_000;
const CANVAS_SAVE_MAX = 1_800_000;
const CANVAS_COVER_MAX = 60_000;
const CANVAS_WORDS_MAX = 40_000;
/** How long a deleted thing is still told to other pages. */
const CANVAS_GONE_DAYS = 30;

function parseCanvas(raw: string | null | undefined): CanvasMeta {
  const kept = (parseJson(raw) ?? {}) as Partial<CanvasMeta>;
  const now = Date.now();
  return {
    pin: kept.pin && typeof kept.pin.salt === 'string' && typeof kept.pin.hash === 'string' ? kept.pin : null,
    fails: Number(kept.fails) || 0,
    waits: Number(kept.waits) || 0,
    until: Number(kept.until) || 0,
    sessions: Array.isArray(kept.sessions) ? kept.sessions.filter((x) => x && typeof x.exp === 'number' && x.exp > now) : [],
    resetAt: Number(kept.resetAt) || 0,
    inExport: kept.inExport === true,
  };
}

async function getCanvasMeta(env: Env): Promise<CanvasMeta> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'canvas'").first<{ value: string }>();
  return parseCanvas(row?.value);
}

const editCanvasMeta = (env: Env, change: (meta: CanvasMeta) => void) => editLock(env, 'canvas', parseCanvas, change);

interface CanvasRow {
  id: string;
  name: string;
  group_id: string | null;
  tag_id: string | null;
  locked: number;
  cover: string;
  words: string;
  rev: number;
  created_at: string;
  changed_at: string;
  deleted_at: string | null;
}

/** A canvas for its card. A locked one never has its picture or its words, also while the door is
 *  open: the page of the canvases always shows it locked. */
const canvasOut = (r: CanvasRow) => ({
  id: r.id,
  name: r.name,
  groupId: r.group_id,
  tagId: r.tag_id,
  locked: !!r.locked,
  cover: r.locked ? '' : r.cover,
  words: r.locked ? '' : r.words,
  createdAt: r.created_at,
  changedAt: r.changed_at,
});

const canvasRow = (env: Env, id: string) => env.DB.prepare('SELECT * FROM canvases WHERE id = ?').bind(id).first<CanvasRow>();

interface TrayRow {
  id: string;
  kind: string;
  body: string;
  device: string;
  created_at: string;
}

async function getTray(env: Env) {
  const rows = await env.DB.prepare('SELECT id, kind, body, device, created_at FROM canvas_tray WHERE deleted_at IS NULL ORDER BY created_at DESC, id LIMIT 300').all<TrayRow>();
  return rows.results.map((r) => ({ ...((parseJson(r.body) ?? {}) as object), id: r.id, kind: r.kind, device: r.device, at: r.created_at }));
}

/** What the tray keeps of a thing, from what a page or the Android app sent. */
function trayBody(body: Record<string, unknown>): string {
  if (body.kind === 'image') {
    const asset = optionalId(body.asset, 'asset');
    const w = Math.round(Number(body.w));
    const h = Math.round(Number(body.h));
    if (!asset || !(w > 0) || !(h > 0) || w > 20_000 || h > 20_000) throw new HttpError(400, 'a picture needs its id and its size');
    return JSON.stringify({ asset, w, h });
  }
  if (body.kind === 'text') return JSON.stringify({ text: text(body.text, 'text', 20_000, 1) });
  if (body.kind === 'link') {
    const url = text(body.url, 'url', 2000, 1);
    if (!/^https?:\/\//i.test(url)) throw new HttpError(400, 'only web addresses');
    return JSON.stringify({ url, title: text(body.title ?? '', 'title', 300) });
  }
  throw new HttpError(400, 'kind must be image, text or link');
}

async function handleCanvas(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.slice('/api/canvas'.length) || '/';
  const method = request.method;
  const now = nowIso();

  // ---------- the page of the canvases ----------

  if (path === '/' && method === 'GET') {
    const [boards, groups, tray] = await Promise.all([
      env.DB.prepare('SELECT * FROM canvases WHERE deleted_at IS NULL ORDER BY changed_at DESC').all<CanvasRow>(),
      env.DB.prepare('SELECT id, name, sort FROM canvas_groups WHERE deleted_at IS NULL ORDER BY sort, name').all<{ id: string; name: string; sort: number }>(),
      getTray(env),
    ]);
    return json(200, { boards: boards.results.map(canvasOut), groups: groups.results, tray });
  }

  const groupMatch = path.match(/^\/groups\/([\w-]{1,64})$/);
  if (groupMatch && method === 'PUT') {
    const body = await readJson(request);
    const name = text(body.name, 'name', 60, 1).trim();
    const sort = body.sort;
    if (typeof sort !== 'number' || !Number.isFinite(sort)) throw new HttpError(400, 'sort must be a number');
    await env.DB.prepare(
      'INSERT INTO canvas_groups (id, name, sort, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (id) DO UPDATE SET name = ?2, sort = ?3, updated_at = ?4, deleted_at = NULL',
    )
      .bind(groupMatch[1], name, sort, now)
      .run();
    return json(200, { id: groupMatch[1], name, sort });
  }
  // The canvases of a deleted group stay, in no group. (They keep its id, so an Undo brings the
  // group back with them; an id of a group that is not there is no group for the page.)
  if (groupMatch && method === 'DELETE') {
    await env.DB.prepare('UPDATE canvas_groups SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NULL').bind(now, groupMatch[1]).run();
    return json(200, { ok: true });
  }

  // ---------- the tray ----------

  // With `board`: also the number of the last save of that canvas, so an open page hears of the
  // changes of another device with one small question.
  if (path === '/tray' && method === 'GET') {
    const board = optionalId(url.searchParams.get('board'), 'board');
    const [tray, row] = await Promise.all([getTray(env), board ? env.DB.prepare('SELECT rev FROM canvases WHERE id = ? AND deleted_at IS NULL').bind(board).first<{ rev: number }>() : null]);
    return json(200, { tray, rev: row?.rev ?? null });
  }
  const trayMatch = path.match(/^\/tray\/([\w-]{1,64})$/);
  if (trayMatch && method === 'PUT') {
    const body = await readJson(request);
    const kept = trayBody(body);
    const device = text(body.device, 'device', 64, 1);
    await env.DB.prepare('INSERT INTO canvas_tray (id, kind, body, device, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (id) DO UPDATE SET kind = ?2, body = ?3, device = ?4, deleted_at = NULL')
      .bind(trayMatch[1], String(body.kind), kept, device, now)
      .run();
    return json(200, { ok: true });
  }
  if (trayMatch && method === 'DELETE') {
    await env.DB.prepare('UPDATE canvas_tray SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL').bind(now, trayMatch[1]).run();
    return json(200, { ok: true });
  }

  // ---------- the lock (as Health has it) ----------

  const meta = await getCanvasMeta(env);
  const wrongPin = (pin: unknown) => checkPin(env, 'canvas', meta, parseCanvas, pin);

  if (path === '/state' && method === 'GET') {
    return json(200, { pin: !!meta.pin, open: await doorOpen(request, CANVAS_KEY, meta), wait: Math.max(0, Math.ceil((meta.until - Date.now()) / 1000)), inExport: meta.inExport });
  }

  if (path === '/unlock' && method === 'POST') {
    if (!meta.pin) return json(200, { key: null });
    const body = await readJson(request);
    const wrong = await wrongPin(body.pin);
    if (wrong) return wrong;
    if (body.check === true) return json(200, { key: null });
    const door = await newDoor();
    await editCanvasMeta(env, (m) => samePin(m, meta) && door.into(m));
    return json(200, { key: door.key });
  }

  if (path === '/lock' && method === 'POST') {
    const key = request.headers.get(CANVAS_KEY);
    if (key) {
      const h = await sha256(key);
      await editCanvasMeta(env, (m) => (m.sessions = m.sessions.filter((s) => s.h !== h)));
    }
    return json(200, { ok: true });
  }

  if (path === '/reset' && method === 'POST') {
    const how = askAnew(request, env);
    await editCanvasMeta(env, (m) => (m.resetAt = Date.now()));
    return how;
  }

  if (path === '/pin' && method === 'PUT') {
    const body = await readJson(request);
    if (meta.pin) {
      if (body.reset === true) {
        const fresh = meta.resetAt > 0 && Date.now() - meta.resetAt < JOURNAL_RESET_MS && (await signedInAt(request, env)) >= meta.resetAt - 2000;
        if (!fresh) return json(403, { error: 'sign in to Bento again first', reset: false });
      } else {
        const wrong = await wrongPin(body.current);
        if (wrong) return wrong;
      }
    }
    const anew = (m: CanvasMeta, pin: CanvasMeta['pin']) => {
      if (!samePin(m, meta)) throw new HttpError(409, PIN_MOVED);
      m.pin = pin;
      m.sessions = [];
      m.resetAt = 0;
      clearCount(m);
    };
    if (body.pin === null) {
      await editCanvasMeta(env, (m) => anew(m, null));
      // Without a PIN no canvas is locked.
      await env.DB.prepare('UPDATE canvases SET locked = 0, updated_at = ?1 WHERE locked = 1').bind(now).run();
      return json(200, { pin: false, key: null });
    }
    if (typeof body.pin !== 'string' || !PIN_RE.test(body.pin)) throw new HttpError(400, 'the PIN is four numbers');
    const salt = randomHex(16);
    const pin = { salt, hash: await pinHash(body.pin, salt) };
    const door = await newDoor();
    await editCanvasMeta(env, (m) => {
      anew(m, pin);
      door.into(m);
    });
    return json(200, { pin: true, key: door.key });
  }

  if (path === '/in-export' && method === 'PUT') {
    const body = await readJson(request);
    if (body.on === true && meta.pin) {
      const wrong = await wrongPin(body.pin);
      if (wrong) return wrong;
    }
    const on = body.on === true;
    await editCanvasMeta(env, (m) => (m.inExport = on));
    return json(200, { inExport: on });
  }

  // ---------- one canvas ----------

  const match = path.match(/^\/boards\/([\w-]{1,64})(\/items|\/copy|\/delete)?$/);
  if (!match) throw new HttpError(404, 'no such API route');
  const [, id, part] = match;
  const board = await canvasRow(env, id);
  /** Null: what is on it may be read, changed and taken away. Else the answer to send. A `pin`
   *  (from the page of the canvases) does where the door is closed. */
  const closed = async (pin?: unknown): Promise<Response | null> => {
    if (!board?.locked || !meta.pin || (await doorOpen(request, CANVAS_KEY, meta))) return null;
    return pin === undefined ? json(423, { error: 'this canvas is locked' }) : wrongPin(pin);
  };

  // Its name, group, tag and lock: what is not sent stays. A new id is a new canvas, and a deleted
  // one comes back (Undo).
  if (!part && method === 'PUT') {
    const body = await readJson(request);
    const { fields } = sentOf(request, body);
    // (What did not change on that device stays as it is here.)
    if (fields && board) for (const f of ['name', 'groupId', 'tagId']) if (!(f in fields)) delete body[f];
    const name = body.name === undefined ? (board?.name ?? '') : text(body.name, 'name', 120).trim();
    const groupId = body.groupId === undefined ? (board?.group_id ?? null) : optionalId(body.groupId, 'groupId');
    const tagId = body.tagId === undefined ? (board?.tag_id ?? null) : optionalId(body.tagId, 'tagId');
    let locked = !!board?.locked;
    if (body.locked === true && !locked) {
      if (!meta.pin) throw new HttpError(409, 'set a PIN first');
      locked = true;
    } else if (body.locked === false && locked) {
      // The lock goes only with the PIN, or through the open door.
      const no = await closed(body.pin);
      if (no) return no;
      locked = false;
    }
    await env.DB.prepare(
      `INSERT INTO canvases (id, name, group_id, tag_id, locked, created_at, changed_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?6)
       ON CONFLICT (id) DO UPDATE SET name = iif(?7, ?2, name), group_id = iif(?8, ?3, group_id), tag_id = iif(?9, ?4, tag_id), locked = iif(?10, ?5, locked), updated_at = ?6, deleted_at = NULL`,
    )
      // (Only what was sent: a rename never takes back a lock that came at the same moment.)
      .bind(id, name, groupId, tagId, locked ? 1 : 0, now, ...[body.name, body.groupId, body.tagId, body.locked].map((v) => (v === undefined ? 0 : 1)))
      .run();
    return json(200, canvasOut((await canvasRow(env, id))!));
  }

  if (!board || (board.deleted_at && !part) || (board.deleted_at && part === '/copy')) throw new HttpError(404, 'no such canvas');

  // What is on it; with `since`: only what changed after that save, and what went.
  if (!part && method === 'GET') {
    const no = await closed();
    if (no) return no;
    const since = Math.max(0, Math.floor(Number(url.searchParams.get('since')) || 0));
    const rows = await env.DB.prepare(since ? 'SELECT id, body, rev, deleted FROM canvas_items WHERE canvas_id = ?1 AND rev > ?2' : 'SELECT id, body, rev, deleted FROM canvas_items WHERE canvas_id = ?1 AND deleted = 0 AND rev > ?2')
      .bind(id, since)
      .all<{ id: string; body: string; rev: number; deleted: number }>();
    // (The number of what was read: a save that came in between is told the next time.)
    const rev = rows.results.reduce((m, r) => Math.max(m, r.rev), since || board.rev);
    const items = rows.results.filter((r) => !r.deleted).map((r) => r.body);
    const gone = rows.results.filter((r) => r.deleted).map((r) => r.id);
    return new Response(`{"rev":${rev},"items":[${items.join(',')}],"gone":${JSON.stringify(gone)}}`, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // (DELETE: one that is not locked.)
  if ((part === '/delete' && method === 'POST') || (!part && method === 'DELETE')) {
    const no = await closed(part ? (await readJson(request)).pin : undefined);
    if (no) return no;
    await env.DB.prepare('UPDATE canvases SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NULL').bind(now, id).run();
    return json(200, { ok: true });
  }

  // Duplicate: a copy of it with an id of its own. The things keep theirs, they belong to the canvas.
  if (part === '/copy' && method === 'POST') {
    const body = await readJson(request);
    const no = await closed(body.pin);
    if (no) return no;
    const to = optionalId(body.to, 'to');
    if (!to || to === id) throw new HttpError(400, 'the copy needs an id of its own');
    const name = text(body.name, 'name', 120).trim();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO canvases (id, name, group_id, tag_id, locked, cover, words, rev, created_at, changed_at, updated_at)
         SELECT ?1, ?2, group_id, tag_id, locked, cover, words, 1, ?3, ?3, ?3 FROM canvases WHERE id = ?4 ON CONFLICT (id) DO NOTHING`,
      ).bind(to, name, now, id),
      env.DB.prepare(
        `INSERT INTO canvas_items (canvas_id, id, body, rev, deleted, updated_at)
         SELECT ?1, id, body, 1, 0, ?2 FROM canvas_items WHERE canvas_id = ?3 AND deleted = 0 ON CONFLICT (canvas_id, id) DO NOTHING`,
      ).bind(to, now, id),
    ]);
    return json(200, canvasOut((await canvasRow(env, to))!));
  }

  // A save: the things that changed { set, del }, and what its card draws now. (Also into a deleted
  // canvas: an Undo then brings back all of it, and a page that did not know of the delete, which
  // the answer says, brings it back itself.)
  if (part === '/items' && method === 'PUT') {
    const no = await closed();
    if (no) return no;
    const body = await readJson(request);
    const set = Array.isArray(body.set) ? (body.set as unknown[]) : [];
    const del = Array.isArray(body.del) ? (body.del as unknown[]) : [];
    if (set.length > 5000 || del.length > 5000) throw new HttpError(413, 'too many things in one save');
    for (const el of set) {
      const e = el as { id?: unknown; type?: unknown } | null;
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !ID_RE.test(e.id) || typeof e.type !== 'string' || !CANVAS_TYPES.has(e.type)) throw new HttpError(400, 'a thing on the canvas is not valid');
      if (JSON.stringify(e).length > CANVAS_ITEM_MAX) throw new HttpError(413, 'a thing on the canvas is too large');
    }
    for (const x of del) if (typeof x !== 'string' || !ID_RE.test(x)) throw new HttpError(400, 'an id is not valid');
    const cover = body.cover === undefined ? null : text(body.cover, 'cover', CANVAS_COVER_MAX);
    const words = body.words === undefined ? null : text(body.words, 'words', CANVAS_WORDS_MAX);
    // Changed on that device a while ago (it had no connection): a thing that was changed here since
    // stays as it is here, and comes to that device with its next look.
    const ages = (body.ages && typeof body.ages === 'object' ? body.ages : {}) as Record<string, unknown>;
    const old = Object.entries(ages).filter(([, a]) => typeof a === 'number' && a > 10_000);
    const late = new Set<string>();
    if (old.length) {
      const rows = await env.DB.prepare('SELECT id, updated_at FROM canvas_items WHERE canvas_id = ?1 AND id IN (SELECT value FROM json_each(?2))').bind(id, JSON.stringify(old.map(([k]) => k))).all<{ id: string; updated_at: string }>();
      for (const r of rows.results) if (Date.parse(r.updated_at) > Date.now() - Number(ages[r.id])) late.add(r.id);
    }
    if (late.size) {
      set.splice(0, set.length, ...set.filter((e) => !late.has((e as { id: string }).id)));
      del.splice(0, del.length, ...del.filter((x) => !late.has(x as string)));
    }
    const things = JSON.stringify(set);
    if (things.length > CANVAS_SAVE_MAX) throw new HttpError(413, 'the save is too large');
    // The same few statements for any number of things (a request has only so many).
    const out = (await env.DB.batch([
      env.DB.prepare('UPDATE canvases SET rev = rev + 1, cover = coalesce(?2, cover), words = coalesce(?3, words), changed_at = ?4, updated_at = ?4 WHERE id = ?1').bind(id, cover, words, now),
      env.DB.prepare(
        `INSERT INTO canvas_items (canvas_id, id, body, rev, deleted, updated_at)
         SELECT ?1, json_extract(value, '$.id'), value, (SELECT rev FROM canvases WHERE id = ?1), 0, ?3 FROM json_each(?2) WHERE true
         ON CONFLICT (canvas_id, id) DO UPDATE SET body = excluded.body, rev = excluded.rev, deleted = 0, updated_at = excluded.updated_at`,
      ).bind(id, things, now),
      env.DB.prepare(
        `UPDATE canvas_items SET deleted = 1, rev = (SELECT rev FROM canvases WHERE id = ?1), updated_at = ?3
         WHERE canvas_id = ?1 AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))`,
      ).bind(id, JSON.stringify(del), now),
      env.DB.prepare('SELECT rev FROM canvases WHERE id = ?').bind(id),
    ])) as { results: { rev: number }[] }[];
    return json(200, { rev: out[3].results[0].rev, deleted: !!board.deleted_at });
  }

  throw new HttpError(404, 'no such API route');
}

// ---------- consistency ----------

/* Routines (the page: src/plugins/consistency): what is done every day, or so many times a week or
 * a month. The server keeps them and what was done; the streak and the line are worked out on the
 * page (stats.ts there). A routine is done or not. (For one version, 1.104, it could be measured:
 * the columns `measure` and `value` of migration 0018 keep what was entered, nothing reads or writes
 * them. The same for `tag_id`: until 1.107 a routine had a tag.) */

const CADENCES = new Set(['day', 'week', 'month']);
/** The most times a routine can be done in a week or a month. */
const MOST_TIMES: Record<string, number> = { day: 1, week: 7, month: 31 };
/** A day counts for the streak when this share of its daily routines is done (percent). */
const TARGET = 75;

interface RoutineRow {
  id: string;
  name: string;
  cadence: string;
  times: number;
  sort: number;
  first_day: string;
  until: string | null;
}

async function getTarget(env: Env): Promise<number> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'consistency'").first<{ value: string }>();
  const kept = parseJson(row?.value) as { target?: unknown } | null;
  const target = kept?.target;
  return typeof target === 'number' && target >= 1 && target <= 100 ? target : TARGET;
}

async function handleRoutines(request: Request, env: Env, path: string): Promise<Response> {
  const method = request.method;
  const mark = async (id: string, day: string) => (await env.DB.prepare('SELECT state FROM routine_marks WHERE routine_id = ?1 AND day = ?2').bind(id, day).first<{ state: number }>())?.state ?? 0;

  if (path === '/api/routines' && method === 'GET') {
    const [rows, marks, target] = await Promise.all([
      env.DB.prepare('SELECT * FROM routines ORDER BY sort, created_at').all<RoutineRow>(),
      // The days of each routine as one text: a year of eight routines is some 3000 marks.
      env.DB.prepare('SELECT routine_id, state, GROUP_CONCAT(day) AS days FROM routine_marks GROUP BY routine_id, state').all<{ routine_id: string; state: number; days: string }>(),
      getTarget(env),
    ]);
    const days: Record<string, { done: string[]; rest: string[] }> = {};
    for (const m of marks.results) (days[m.routine_id] ??= { done: [], rest: [] })[m.state === 2 ? 'rest' : 'done'] = m.days.split(',');
    return json(200, { routines: rows.results.map((r) => ({ id: r.id, name: r.name, cadence: r.cadence, times: r.times, sort: r.sort, first: r.first_day, until: r.until })), days, target });
  }

  if (path === '/api/routines/target' && method === 'PUT') {
    const { target } = await readJson(request);
    if (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > 100) throw new HttpError(400, 'target must be 1 to 100 percent');
    await env.DB.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind('consistency', JSON.stringify({ target })).run();
    return json(200, { target });
  }

  const dayMatch = path.match(/^\/api\/routines\/([\w-]{1,64})\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (dayMatch && method === 'PUT') {
    const [, id, day] = dayMatch;
    if (!isDate(day)) throw new HttpError(400, 'not a date');
    const mine = await readJson(request);
    const sent = sentOf(request, mine);
    const { body, keep } = await merge(env.DB, 'mark', `${id}:${day}`, sent, { state: mine.state }, { state: await mark(id, day) });
    const { state } = body;
    if (state !== 0 && state !== 1 && state !== 2) throw new HttpError(400, 'state must be 0, 1 or 2');
    if (state === 0) await env.DB.prepare('DELETE FROM routine_marks WHERE routine_id = ?1 AND day = ?2').bind(id, day).run();
    else await env.DB.prepare('INSERT INTO routine_marks (routine_id, day, state, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (routine_id, day) DO UPDATE SET state = ?3, updated_at = ?4').bind(id, day, state, nowIso()).run();
    await keep.run();
    return json(200, { state });
  }

  const one = path.match(/^\/api\/routines\/([\w-]{1,64})$/);
  if (one && method === 'PUT') {
    const mine = await readJson(request);
    const old = await env.DB.prepare('SELECT * FROM routines WHERE id = ?').bind(one[1]).first<RoutineRow>();
    const { body, keep } = await merge(env.DB, 'routine', one[1], sentOf(request, mine), mine, old && { name: old.name, cadence: old.cadence, times: old.times, sort: old.sort, first: old.first_day, until: old.until }, { together: [['cadence', 'times']] });
    const name = text(body.name, 'name', 120, 1).trim();
    const { cadence, sort, first } = body;
    if (typeof cadence !== 'string' || !CADENCES.has(cadence)) throw new HttpError(400, 'cadence must be day, week or month');
    const times = cadence === 'day' ? 1 : body.times;
    if (typeof times !== 'number' || !Number.isInteger(times) || times < 1 || times > MOST_TIMES[cadence]) throw new HttpError(400, `times must be 1 to ${MOST_TIMES[cadence]}`);
    if (typeof sort !== 'number' || !Number.isFinite(sort)) throw new HttpError(400, 'sort must be a number');
    if (!isDate(first)) throw new HttpError(400, 'first must be a date');
    const until = body.until == null ? null : body.until;
    if (until !== null && !isDate(until)) throw new HttpError(400, 'until must be a date');
    await env.DB.prepare(
      `INSERT INTO routines (id, name, cadence, times, sort, first_day, until, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
       ON CONFLICT (id) DO UPDATE SET name = ?2, cadence = ?3, times = ?4, sort = ?5, first_day = ?6, until = ?7, updated_at = ?8`,
    )
      .bind(one[1], name, cadence, times, sort, first, until, nowIso())
      .run();
    await keep.run();
    return json(200, { id: one[1], name, cadence, times, sort, first, until });
  }

  throw new HttpError(404, 'no such API route');
}

// ---------- fitness ----------

/* Fitness (the page: src/plugins/fitness): what Garmin Connect has of the person's watch. The
 * Worker reads it with the person's own key (garmin.ts) and keeps a copy in fitness_days and
 * fitness_activities; the page never talks to Garmin.
 *
 * The key is kept as the address of a Google calendar is: in `meta` (key `fitness`), never sent
 * back to the page, and in no export, backup or log. The reading goes in steps, since one request
 * of a Worker may ask only so many others: the first one takes the numbers of a year and the
 * activities, the next ones go back four weeks at a time for the nights, HRV and Body Battery.
 * After that each reading takes the last days again (a watch can come to Garmin late). The curves
 * of an older day are read when that day is opened. No PIN. */

interface FitnessMeta {
  key: string | null;
  token: string | null;
  tokenEnds: number;
  /** The last reading that worked (ms), and what went wrong since. */
  at: number;
  error: string | null;
  /** Garmin does not take the key any more. */
  keyBad: boolean;
  /** The first day Garmin has something for. */
  first: string | null;
  /** The nights, HRV and Body Battery are here from this day on; on `first` all of them are. */
  back: string | null;
  zones: number[] | null;
  inExport: boolean;
}

const FITNESS_CRON = '17 * * * *';
/** Reading again by itself (the page is opened, or comes back) waits this long. */
const FITNESS_FRESH_MS = 10 * 60_000;
/** The most days of one question (Garmin: 31 for sleep and Body Battery). */
const FITNESS_SPAN = 28;
const ACTIVITY_PAGE = 99;
/** A part of a day to keep (migration 0019). */
type Saved = [day: string, part: string, body: unknown];

function parseFitness(raw: string | null | undefined): FitnessMeta {
  const kept = (parseJson(raw) ?? {}) as Partial<FitnessMeta>;
  return {
    key: typeof kept.key === 'string' && kept.key ? kept.key : null,
    token: typeof kept.token === 'string' && kept.token ? kept.token : null,
    tokenEnds: Number(kept.tokenEnds) || 0,
    at: Number(kept.at) || 0,
    error: typeof kept.error === 'string' ? kept.error : null,
    keyBad: kept.keyBad === true,
    first: isDate(kept.first) ? kept.first : null,
    back: isDate(kept.back) ? kept.back : null,
    zones: Array.isArray(kept.zones) && kept.zones.length === 6 ? kept.zones.map(Number) : null,
    inExport: kept.inExport === true,
  };
}

async function getFitness(env: Env): Promise<FitnessMeta> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'fitness'").first<{ value: string }>();
  return parseFitness(row?.value);
}
const editFitness = (env: Env, change: (meta: FitnessMeta) => void) => editLock(env, 'fitness', parseFitness, change);

/** What the page may know: never the key, never the token. */
const fitnessOut = (m: FitnessMeta) => ({
  connected: !!m.key,
  at: m.at || null,
  error: m.error,
  keyBad: m.keyBad,
  first: m.first,
  /** A part of the past is still to be read. */
  more: !!m.key && (!m.first || !m.back || m.back > m.first),
  back: m.back,
  zones: m.zones,
  inExport: m.inExport,
});

/** Garmin, or (only in local development) the stand-in of scripts/garmin-proxy.mjs. */
const garminHost = (env: Env): string => (env.DEV_ACCESS_BYPASS === 'local-only' && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(env.GARMIN_HOST ?? '') ? env.GARMIN_HOST! : GARMIN);

/** Asks Garmin with the token there is, and with a new one when that has ended. */
function garminAsker(env: Env, meta: FitnessMeta): (path: string) => Promise<unknown> {
  const key = meta.key;
  if (!key) throw new HttpError(400, 'Garmin is not connected');
  const host = garminHost(env);
  let token: Promise<string> | null = meta.token && meta.tokenEnds > Date.now() + 5 * 60_000 ? Promise.resolve(meta.token) : null;
  const anew = async (): Promise<string> => {
    const got = await garminToken(host, key);
    await editFitness(env, (m) => {
      if (m.key === key) Object.assign(m, { token: got.token, tokenEnds: got.ends });
    });
    return got.token;
  };
  let renewed = !token;
  return async (path) => {
    const mine = (token ??= anew());
    try {
      return await garminGet(host, await mine, path);
    } catch (err) {
      // A token can end before its time: a new one, once. (Several questions run side by side: the
      // first that is refused asks for it, the others wait for the same one.)
      if (!(err instanceof GarminError) || (err.status !== 401 && err.status !== 403)) throw err;
      if (token === mine) {
        if (renewed) throw err;
        renewed = true;
        token = anew();
      }
      return garminGet(host, await token!, path);
    }
  };
}

async function saveFitness(env: Env, rows: Saved[]): Promise<void> {
  if (!rows.length) return;
  // (One statement for all of them: a request of a Worker has only so many.)
  await env.DB.prepare(
    `INSERT INTO fitness_days (day, part, body, updated_at)
     SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), ?2 FROM json_each(?1) WHERE true
     ON CONFLICT (day, part) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
  )
    .bind(JSON.stringify(rows.map(([day, part, body]) => [day, part, JSON.stringify(body)])), nowIso())
    .run();
}

/** The activities of these days as Garmin has them now; one deleted there goes here too (`whole`:
 *  the answer has all of them). */
async function saveActivities(env: Env, list: Activity[], whole: { from: string; to: string } | null): Promise<void> {
  if (list.length)
    await env.DB.prepare(
      `INSERT INTO fitness_activities (id, day, body, updated_at)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), ?2 FROM json_each(?1) WHERE true
       ON CONFLICT (id) DO UPDATE SET day = excluded.day, body = excluded.body, updated_at = excluded.updated_at`,
    )
      .bind(JSON.stringify(list.map((a) => [a.id, a.day, JSON.stringify(a)])), nowIso())
      .run();
  if (whole)
    await env.DB.prepare('DELETE FROM fitness_activities WHERE day BETWEEN ?1 AND ?2 AND id NOT IN (SELECT value FROM json_each(?3))')
      .bind(whole.from, whole.to, JSON.stringify(list.map((a) => a.id)))
      .run();
}

async function saveWeights(env: Env, answer: unknown, from: string, to: string): Promise<Saved[]> {
  const list = readWeight(answer);
  await env.DB.prepare("DELETE FROM fitness_days WHERE part = 'weight' AND day BETWEEN ?1 AND ?2 AND day NOT IN (SELECT value FROM json_each(?3))")
    .bind(from, to, JSON.stringify(list.map(([day]) => day)))
    .run();
  return list.map(([day, w]) => [day, 'weight', w]);
}

/** One step of reading Garmin. `today`: the day where the person is. `whole`: also what Garmin
 *  gives for one day at a time (the page asks for it; the hourly reading does not). */
async function readGarmin(env: Env, meta: FitnessMeta, today: string, whole: boolean, force: boolean): Promise<FitnessMeta> {
  const ask = garminAsker(env, meta);
  const key = meta.key;
  const keep = (change: (m: FitnessMeta) => void) => editFitness(env, (m) => void (m.key === key && change(m)));
  const rows: Saved[] = [];
  const put = (part: string, list: [string, unknown][]) => rows.push(...list.map(([day, body]): Saved => [day, part, body]));
  /** What is nice to have: a failure of one of them does not stop the others. (But the key or a
   *  wait that Garmin asks for does.) */
  const maybe = (path: string) =>
    ask(path).catch((err: unknown) => {
      if (err instanceof GarminError && (err.status === 401 || err.status === 429 || err.status === 0)) throw err;
      return undefined;
    });
  const days = (from: string, to: string) => `/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}`;
  const weight = (from: string, to: string) => `/weight-service/weight/range/${from}/${to}?includeAll=true`;
  const vo2 = (from: string, to: string) => `/metrics-service/metrics/maxmet/daily/${from}/${to}`;
  const activities = (start: number, from: string) => `/activitylist-service/activities/search/activities?start=${start}&limit=${ACTIVITY_PAGE}&startDate=${from}`;
  /** The nights, HRV and Body Battery of these days (at most FITNESS_SPAN). */
  const nights = async (from: string, to: string) => {
    const [sleep, hrv, batt] = await Promise.all([
      maybe(`/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`),
      maybe(`/hrv-service/hrv/daily/${from}/${to}`),
      maybe(`/wellness-service/wellness/bodyBattery/reports/daily?startDate=${from}&endDate=${to}&chunks=48`),
    ]);
    put('sleep', readNights(sleep));
    put('hrv', readHrv(hrv));
    put('c.batt', readBattery(batt));
  };

  // The first one: the numbers of a year, so that the page has something to show, and where the
  // data begins. The same after a long time without a reading (the plugin was off, a key had
  // ended): the steps after this one only go back some days, and the weeks between would stay empty.
  const away = meta.at > 0 && daysApart(new Date(meta.at).toISOString().slice(0, 10), today) > FITNESS_SPAN - 4;
  if (!meta.first || away) {
    const from = addDays(today, -364);
    const [sums, kilos, max, zones] = await Promise.all([ask(days(from, today)), maybe(weight(from, today)), maybe(vo2(from, today)), maybe('/biometric-service/heartRateZones/v2')]);
    const list = readDays(sums);
    put('sum', list);
    put('vo2', readVo2(max));
    if (kilos !== undefined) rows.push(...(await saveWeights(env, kilos, from, today)));
    for (let start = 0; start < 10 * ACTIVITY_PAGE; start += ACTIVITY_PAGE) {
      const page = readActivities(await ask(activities(start, from)));
      await saveActivities(env, page, null);
      if (page.length < ACTIVITY_PAGE) break;
    }
    await saveFitness(env, rows);
    const first = list.reduce((a, [day]) => (day < a ? day : a), meta.first ?? today);
    return keep((m) => Object.assign(m, { at: 0, first, back: addDays(today, 1), zones: readZones(zones) ?? m.zones, error: null, keyBad: false }));
  }

  // Four weeks more of the past, until the first day. The fitness age comes a day at a time: one
  // for each week is enough for a line.
  let back = meta.back ?? addDays(today, 1);
  const past = async (first: string) => {
    const to = addDays(back, -1);
    const from = [first, addDays(back, -FITNESS_SPAN)].sort()[1];
    await nights(from, to);
    for (let day = to; day >= from; day = addDays(day, -7)) {
      const age = readAge(await maybe(`/fitnessage-service/fitnessage/v2/${day}`));
      if (age) rows.push([day, 'age', age]);
    }
    back = from;
  };
  // (The last days were read a moment ago, by the step before this one.)
  if (back > meta.first && !force && Date.now() - meta.at < FITNESS_FRESH_MS) {
    await past(meta.first);
    await saveFitness(env, rows);
    return keep((m) => void (m.back = back));
  }

  // The last days: from two days before the last reading (a watch can sync late), and what is
  // asked for a day at a time for today and yesterday.
  const since = meta.at ? addDays(new Date(meta.at).toISOString().slice(0, 10), -2) : addDays(today, -2);
  const recent = [meta.first, addDays(today, 1 - FITNESS_SPAN), since < today ? since : addDays(today, -1)].sort()[2];
  const month = addDays(today, 1 - FITNESS_SPAN);
  const two = whole ? [addDays(today, -1), today].filter((d) => d >= meta.first!) : [];
  const [sums, acts, kilos, max, ...single] = await Promise.all([
    ask(days(recent, today)),
    maybe(activities(0, recent)),
    maybe(weight(month, today)),
    maybe(vo2(month, today)),
    nights(recent, today),
    ...two.flatMap((day) => [
      maybe(`/wellness-service/wellness/dailyHeartRate?date=${day}`).then((x) => x && rows.push([day, 'c.heart', readHeart(day, x)])),
      maybe(`/hrv-service/hrv/${day}`).then((x) => x && rows.push([day, 'c.hrv', readHrvNight(day, x)])),
      maybe(`/usersummary-service/usersummary/daily?calendarDate=${day}`).then((x) => {
        const moving = readMoving(x);
        if (moving) rows.push([day, 'moving', moving]);
      }),
      maybe(`/fitnessage-service/fitnessage/v2/${day}`).then((x) => {
        const age = readAge(x);
        if (age) rows.push([day, 'age', age]);
      }),
      maybe(`/nutrition-service/food/logs/${day}?includeMedia=false`).then((x) => {
        const food = readFood(x);
        if (food) rows.push([day, 'food', food]);
      }),
    ]),
  ]);
  void single;
  const list = readDays(sums);
  put('sum', list);
  put('vo2', readVo2(max));
  if (kilos !== undefined) rows.push(...(await saveWeights(env, kilos, month, today)));
  if (acts !== undefined) {
    const page = readActivities(acts);
    await saveActivities(env, page, page.length < ACTIVITY_PAGE ? { from: recent, to: addDays(today, 1) } : null);
  }
  // (Blood oxygen by the hour: only where the watch measures it.)
  if (whole)
    for (const [day, sum] of list)
      if (sum.oxygen && two.includes(day)) {
        const ox = await maybe(`/wellness-service/wellness/daily/spo2acclimation/${day}`);
        if (ox) rows.push([day, 'c.oxygen', readOxygen(day, ox)]);
      }

  if (back > meta.first) await past(meta.first);
  await saveFitness(env, rows);
  return keep((m) => Object.assign(m, { at: Date.now(), error: null, keyBad: false, back: !m.back || back < m.back ? back : m.back }));
}

const clearFitness = (env: Env) => env.DB.batch([env.DB.prepare('DELETE FROM fitness_days'), env.DB.prepare('DELETE FROM fitness_activities')]);

/** A step of reading; what goes wrong is kept for the page to say. */
async function fitnessStep(env: Env, meta: FitnessMeta, today: string, whole: boolean, force = false): Promise<FitnessMeta> {
  try {
    const out = await readGarmin(env, meta, today, whole, force);
    // (Delete all came while this step ran: what it wrote after that goes too.)
    if (!out.key && !out.first) await clearFitness(env);
    return out;
  } catch (err) {
    if (!(err instanceof GarminError)) throw err;
    return editFitness(env, (m) => {
      if (m.key !== meta.key) return;
      m.error = err.message;
      m.keyBad = err.status === 401;
    });
  }
}

/** Every hour: only while Garmin is connected and the plugin is on. */
async function fitnessHourly(env: Env): Promise<void> {
  const [meta, plugins] = await Promise.all([getFitness(env), getPlugins(env)]);
  if (!meta.key || meta.keyBad || plugins.off.includes('fitness')) return;
  await fitnessStep(env, meta, nowIso().slice(0, 10), false);
}

async function handleFitness(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method;
  const isToday = (v: unknown): v is string => isDate(v) && Math.abs(daysApart(nowIso().slice(0, 10), v)) <= 1;

  if (path === '/api/fitness/state' && method === 'GET') return json(200, fitnessOut(await getFitness(env)));

  // The key: tried at Garmin first, then kept. It is never given back.
  if (path === '/api/fitness/key' && method === 'PUT') {
    const { key } = await readJson(request);
    const typed = typeof key === 'string' ? key.trim() : '';
    if (!/^[\x21-\x7e]{16,4000}$/.test(typed)) throw new HttpError(400, 'this is not a key of Garmin');
    let got: { token: string; ends: number };
    try {
      got = await garminToken(garminHost(env), typed);
    } catch (err) {
      if (err instanceof GarminError) throw new HttpError(err.status === 401 ? 400 : 502, err.message);
      throw err;
    }
    return json(200, fitnessOut(await editFitness(env, (m) => Object.assign(m, { key: typed, token: got.token, tokenEnds: got.ends, error: null, keyBad: false }))));
  }
  // Disconnect: what was read stays.
  if (path === '/api/fitness/key' && method === 'DELETE') return json(200, fitnessOut(await editFitness(env, (m) => Object.assign(m, { key: null, token: null, tokenEnds: 0, error: null, keyBad: false }))));

  // One step of reading: the page asks again while there is `more`.
  if (path === '/api/fitness/read' && method === 'POST') {
    const body = await readJson(request);
    if (!isToday(body.today)) throw new HttpError(400, 'today must be the date of today');
    const meta = await getFitness(env);
    if (!meta.key) throw new HttpError(400, 'Garmin is not connected');
    const out = fitnessOut(meta);
    if (body.force !== true && !out.more && Date.now() - meta.at < FITNESS_FRESH_MS) return json(200, { ...out, read: false });
    return json(200, { ...fitnessOut(await fitnessStep(env, meta, body.today, true, body.force === true)), read: true });
  }

  // The days without their curves, and the activities. (Put together as text: what is kept is
  // JSON already.)
  if (path === '/api/fitness' && method === 'GET') {
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (!isDate(from) || !isDate(to) || to < from || daysApart(from, to) > 400) throw new HttpError(400, 'from and to must be dates, at most 400 days apart');
    const [rows, acts] = await Promise.all([
      env.DB.prepare("SELECT day, part, body FROM fitness_days WHERE day BETWEEN ?1 AND ?2 AND part NOT LIKE 'c.%' ORDER BY day").bind(from, to).all<{ day: string; part: string; body: string }>(),
      env.DB.prepare('SELECT body FROM fitness_activities WHERE day BETWEEN ?1 AND ?2 ORDER BY day').bind(from, to).all<{ body: string }>(),
    ]);
    const days = new Map<string, string[]>();
    for (const r of rows.results) {
      const parts = days.get(r.day) ?? [];
      parts.push(`${JSON.stringify(r.part)}:${r.body}`);
      days.set(r.day, parts);
    }
    const text = `{"days":{${[...days].map(([day, parts]) => `"${day}":{${parts.join()}}`).join()}},"activities":[${acts.results.map((r) => r.body).join()}]}`;
    return new Response(text, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // The curves of one day. An older one is read from Garmin when it is opened the first time.
  const dayMatch = path.match(/^\/api\/fitness\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (dayMatch && method === 'GET') {
    const day = dayMatch[1];
    if (!isDate(day)) throw new HttpError(400, 'not a date');
    const kept = async () => (await env.DB.prepare('SELECT part, body, updated_at AS at FROM fitness_days WHERE day = ?1').bind(day).all<{ part: string; body: string; at: string }>()).results;
    let rows = await kept();
    const meta = await getFitness(env);
    // (Read while the day still ran, it ends in the middle of it: read once more when it is over.)
    const done = rows.some((r) => r.part === 'c.heart' && (r.at >= `${addDays(day, 1)}T06:00` || day >= nowIso().slice(0, 10)));
    if (meta.key && !meta.keyBad && rows.length && !done && day < addDays(nowIso().slice(0, 10), 1)) {
      try {
        const ask = garminAsker(env, meta);
        const [heart, hrv, moving, ox] = await Promise.all([
          ask(`/wellness-service/wellness/dailyHeartRate?date=${day}`),
          ask(`/hrv-service/hrv/${day}`),
          ask(`/usersummary-service/usersummary/daily?calendarDate=${day}`),
          rows.some((r) => r.part === 'sum' && r.body.includes('"oxygen"')) ? ask(`/wellness-service/wellness/daily/spo2acclimation/${day}`) : null,
        ]);
        const m = readMoving(moving);
        const got: Saved[] = [[day, 'c.heart', readHeart(day, heart)], [day, 'c.hrv', readHrvNight(day, hrv)]];
        if (m) got.push([day, 'moving', m]);
        if (ox) got.push([day, 'c.oxygen', readOxygen(day, ox)]);
        await saveFitness(env, got);
        rows = await kept();
      } catch (err) {
        // (What is there shows; the next time it is asked for again.)
        if (!(err instanceof GarminError)) throw err;
      }
    }
    const curves = rows.filter((r) => r.part.startsWith('c.')).map((r) => `${JSON.stringify(r.part.slice(2))}:${r.body}`);
    const moving = rows.find((r) => r.part === 'moving');
    return new Response(`{"day":"${day}","curves":{${curves.join()}},"moving":${moving?.body ?? 'null'}}`, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  if (path === '/api/fitness/in-export' && method === 'PUT') {
    const { on } = await readJson(request);
    return json(200, fitnessOut(await editFitness(env, (m) => void (m.inExport = on === true))));
  }

  // Everything that was read goes, and the connection with it (else the next reading would bring
  // it back). It stays at Garmin.
  if (path === '/api/fitness/delete' && method === 'POST') {
    const meta = await editFitness(env, (m) => Object.assign(m, { key: null, token: null, tokenEnds: 0, at: 0, error: null, keyBad: false, first: null, back: null, zones: null }));
    await clearFitness(env);
    return json(200, fitnessOut(meta));
  }

  throw new HttpError(404, 'no such API route');
}

// ---------- moving to another server (move.ts) ----------

/** `GET /api/move`: what is here. `GET /api/move/rows?table=&from=&to=<public key>`: some of it, for
 *  that server. Both want the PIN of every lock that is set (423 says of which). `POST
 *  /api/move/start`, `POST /api/move/rows`: the other side. */
async function handleMove(request: Request, env: Env, url: URL): Promise<Response> {
  const { pathname: path } = url;
  if (request.method === 'GET') {
    const [j, c, v] = await Promise.all([getJournal(env), getCycle(env), getCanvasMeta(env)]);
    const open = await Promise.all([journalOpen(request, j), doorOpen(request, CYCLE_KEY, c), doorOpen(request, CANVAS_KEY, v)]);
    const locked = ['journal', 'cycle', 'canvas'].filter((_, i) => !open[i]);
    if (locked.length) return json(423, { error: 'a PIN is needed first', locked });
    if (path === '/api/move') {
      const pictures: string[] = [];
      let cursor: string | undefined;
      do {
        const listed = await env.MEDIA.list({ prefix: 'img/', cursor });
        pictures.push(...listed.objects.map((o) => o.key.slice(4)));
        cursor = listed.truncated ? listed.cursor : undefined;
      } while (cursor);
      return json(200, { version: VERSION, tables: await whatIsHere(env.DB), pictures });
    }
    const table = url.searchParams.get('table') ?? '';
    // (A + in an address is a space.)
    const to = (url.searchParams.get('to') ?? '').replace(/ /g, '+');
    if (path !== '/api/move/rows' || !Object.hasOwn(TABLES, table) || !to) throw new HttpError(400, 'no such table');
    const { rows, next } = await rowsOf(env.DB, table, Math.max(0, Math.floor(Number(url.searchParams.get('from')) || 0)));
    return json(200, { box: await sealFor(to, { rows }), next });
  }
  if (path === '/api/move/start' && request.method === 'POST') return json(200, await begin(env.DB));
  if (path === '/api/move/rows' && request.method === 'POST') {
    const { table, box, empty } = await readJson(request);
    if (typeof table !== 'string' || !Object.hasOwn(TABLES, table)) throw new HttpError(400, 'no such table');
    const said = await openBox(await sealKey(env), box as Box);
    if (!said || !Array.isArray(said.rows)) throw new HttpError(400, 'it was not made for this server');
    await takeRows(env.DB, table, said.rows as Record<string, unknown>[], empty === true);
    return json(200, { ok: true });
  }
  throw new HttpError(404, 'no such API route');
}

// ---------- export and backup ----------

/** Everything as one file. `journal`, `cycle`, `locked`: with the journal, with the days of Health,
 *  with what is on locked canvases (the nightly copy always; Export everything only when the person
 *  turned that on in their settings). */
async function exportAll(env: Env, journal: boolean, cycle: boolean, fitness: boolean, locked: boolean) {
  const [items, series, pages, revisions, tags, events, notes, transcripts, eventTags, eventRoles, plugins, prefs, journalRes, cycleRes, routines, routineMarks, consistencyTarget, fitnessDays, fitnessActivities, canvases, canvasItems, canvasGroups, canvasTray] = await Promise.all([
    env.DB.prepare('SELECT * FROM items ORDER BY day, sort').all(),
    env.DB.prepare('SELECT * FROM series ORDER BY first_day').all(),
    env.DB.prepare('SELECT * FROM week_pages ORDER BY week').all(),
    env.DB.prepare('SELECT * FROM page_revisions ORDER BY week, revision').all(),
    env.DB.prepare('SELECT * FROM tags ORDER BY sort').all(),
    env.DB.prepare('SELECT * FROM events ORDER BY day, start_min').all(),
    env.DB.prepare('SELECT * FROM notes ORDER BY kind, day').all(),
    env.DB.prepare('SELECT * FROM transcripts ORDER BY note_id').all(),
    getEventTags(env),
    getEventRoles(env),
    getPlugins(env),
    getPrefs(env),
    journal ? env.DB.prepare('SELECT * FROM journal ORDER BY day').all() : Promise.resolve(null),
    cycle ? env.DB.prepare('SELECT * FROM cycle_days ORDER BY day').all() : Promise.resolve(null),
    env.DB.prepare('SELECT * FROM routines ORDER BY sort').all(),
    env.DB.prepare('SELECT * FROM routine_marks ORDER BY day, routine_id').all(),
    getTarget(env),
    // (Without the curves of the days: they are large, and Garmin has them.)
    fitness ? env.DB.prepare("SELECT * FROM fitness_days WHERE part NOT LIKE 'c.%' ORDER BY day, part").all() : Promise.resolve(null),
    fitness ? env.DB.prepare('SELECT * FROM fitness_activities ORDER BY day').all() : Promise.resolve(null),
    env.DB.prepare(locked ? 'SELECT * FROM canvases ORDER BY created_at' : "SELECT id, name, group_id, tag_id, locked, CASE locked WHEN 0 THEN cover ELSE '' END AS cover, CASE locked WHEN 0 THEN words ELSE '' END AS words, rev, created_at, changed_at, updated_at, deleted_at FROM canvases ORDER BY created_at").all(),
    env.DB.prepare(`SELECT * FROM canvas_items WHERE deleted = 0${locked ? '' : ' AND canvas_id IN (SELECT id FROM canvases WHERE locked = 0)'} ORDER BY canvas_id, id`).all(),
    env.DB.prepare('SELECT * FROM canvas_groups ORDER BY sort').all(),
    env.DB.prepare('SELECT * FROM canvas_tray WHERE deleted_at IS NULL ORDER BY created_at').all(),
  ]);
  const journalDays = journalRes?.results;
  const cycleDays = cycleRes?.results;
  return {
    app: 'bento',
    plugins,
    prefs,
    ...(journalDays ? { journal: journalDays } : {}),
    ...(cycleDays ? { cycle: cycleDays } : {}),
    ...(fitnessDays ? { fitness: { days: fitnessDays.results, activities: fitnessActivities?.results ?? [] } } : {}),
    version: VERSION,
    exportedAt: nowIso(),
    items: items.results,
    series: series.results,
    weekPages: pages.results,
    pageRevisions: revisions.results,
    tags: tags.results,
    events: events.results,
    notes: notes.results,
    // Of an older kind of meeting notes: kept, shown nowhere.
    transcripts: transcripts.results,
    eventTags,
    eventRoles,
    routines: routines.results,
    routineMarks: routineMarks.results,
    consistencyTarget,
    canvases: canvases.results,
    canvasItems: canvasItems.results,
    canvasGroups: canvasGroups.results,
    canvasTray: canvasTray.results,
  };
}

async function runBackup(env: Env) {
  const data = env.COPY ? null : await exportAll(env, true, true, true, true);
  // What was deleted from a canvas long ago needs no telling to another page any more.
  await env.DB.prepare('DELETE FROM canvas_items WHERE deleted = 1 AND updated_at < ?').bind(new Date(Date.now() - CANVAS_GONE_DAYS * 86_400_000).toISOString()).run();
  // (Longer than that no device is away with its changes.)
  await env.DB.prepare('DELETE FROM edits WHERE updated_at < ?').bind(new Date(Date.now() - 400 * 86_400_000).toISOString()).run();
  if (!data) {
    env.COPY!();
    const result = { at: nowIso(), key: 'backups', items: 0, weekPages: 0 };
    await env.DB.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind('last_backup', JSON.stringify(result)).run();
    return result;
  }
  const key = `snapshots/bento-${data.exportedAt.slice(0, 10)}.json`;
  await env.BACKUPS.put(key, JSON.stringify(data), { httpMetadata: { contentType: 'application/json' } });

  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const listed = await env.BACKUPS.list({ prefix: 'snapshots/', cursor });
    keys.push(...listed.objects.map((o) => o.key));
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  keys.sort();
  const old = keys.slice(0, Math.max(0, keys.length - BACKUPS_KEPT));
  if (old.length) await env.BACKUPS.delete(old);

  const result = { at: data.exportedAt, key, items: data.items.length, weekPages: data.weekPages.length };
  await env.DB.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind('last_backup', JSON.stringify(result)).run();
  return result;
}

// ---------- routing ----------

async function softDelete(env: Env, table: 'events' | 'notes', id: string, sent: Sent) {
  const now = nowIso();
  if (!(await mayDelete(env.DB, table === 'events' ? 'event' : 'note', [id], sent))) {
    const row = await env.DB.prepare(`SELECT * FROM ${table} WHERE id = ? AND deleted_at IS NULL`).bind(id).first();
    if (row) return { kept: table === 'events' ? eventOut(row as unknown as EventRow) : noteOut(row as unknown as NoteRow) };
  }
  await env.DB.prepare(`UPDATE ${table} SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NULL`).bind(now, id).run();
  return { ok: true };
}

async function handleApi(request: Request, env: Env, email: string): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === '/api/me' && method === 'GET') return json(200, { email, version: VERSION });

  if (path === '/api/boot' && method === 'GET') {
    const [tags, settings, links, hints, eventTags, eventRoles, roles, plugins, prefs, seal] = await Promise.all([liveTags(env), getSettings(env), getCalendars(env), tagHints(env), getEventTags(env), getEventRoles(env), roleHints(env), getPlugins(env), getPrefs(env), sealKey(env)]);
    return json(200, { email, version: VERSION, tags: tags.map(tagOut), settings, calendars: links.map(calendarOut), hints, eventTags, eventRoles, roleHints: roles, plugins, prefs, seal: { pub: seal.pub } });
  }

  if (path === '/api/move' || path.startsWith('/api/move/')) return handleMove(request, env, url);
  const sealed = path.match(/^\/api\/sealed\/(journal|cycle)$/);
  if (sealed && method === 'POST') return handleSealed(request, env, sealed[1]);
  if (path === '/api/journal' || path.startsWith('/api/journal/')) return handleJournal(request, env, url);
  if (path === '/api/cycle' || path.startsWith('/api/cycle/')) return handleCycle(request, env, url);
  if (path === '/api/canvas' || path.startsWith('/api/canvas/')) return handleCanvas(request, env, url);
  if (path === '/api/routines' || path.startsWith('/api/routines/')) return handleRoutines(request, env, path);
  if (path === '/api/fitness' || path.startsWith('/api/fitness/')) return handleFitness(request, env, url);

  if (path === '/api/health' && method === 'GET') {
    const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_backup'").first<{ value: string }>();
    return json(200, { version: VERSION, lastBackup: row ? JSON.parse(row.value) : null });
  }

  if (path === '/api/week' && method === 'GET') {
    const start = url.searchParams.get('start');
    if (!isDate(start) || new Date(`${start}T00:00:00Z`).getUTCDay() !== 1) throw new HttpError(400, 'start must be the date of a Monday');
    const end = addDays(start, 6);
    // The repeats are read once (for the tasks to make, and for the answer), and the items and
    // the notes come in one trip to the database.
    const series = (await env.DB.prepare('SELECT * FROM series WHERE deleted_at IS NULL').all<SeriesRow>()).results;
    await materialize(
      env,
      start,
      end,
      series.filter((s) => s.first_day < end && (!s.until || s.until >= start)),
    );
    const [items, pages] = (await env.DB.batch([
      env.DB.prepare('SELECT * FROM items WHERE day BETWEEN ? AND ? AND deleted_at IS NULL ORDER BY sort').bind(start, end),
      env.DB.prepare('SELECT * FROM week_pages WHERE week = ?').bind(start),
    ])) as [{ results: ItemRow[] }, { results: PageRow[] }];
    return json(200, { start, items: items.results.map(itemOut), series: series.map(seriesOut), page: pageOut(start, pages.results[0] ?? null) });
  }

  // Everything of all weeks, for the copy on a device (src/plugins/notes/useWeek.ts). The tasks of a
  // repeat that were not made yet are worked out there; `away`: the ones that are not to be made,
  // since they were deleted or moved.
  if (path === '/api/weeks' && method === 'GET') {
    const [items, pages, series, away] = await Promise.all([
      env.DB.prepare('SELECT * FROM items WHERE deleted_at IS NULL ORDER BY day, sort').all<ItemRow>(),
      env.DB.prepare('SELECT * FROM week_pages').all<PageRow>(),
      env.DB.prepare('SELECT * FROM series WHERE deleted_at IS NULL').all<SeriesRow>(),
      env.DB.prepare("SELECT id FROM items WHERE series_id IS NOT NULL AND (deleted_at IS NOT NULL OR (id LIKE series_id || '-%' AND id != series_id || '-' || day))").all<{ id: string }>(),
    ]);
    return json(200, { items: items.results.map(itemOut), pages: pages.results.map((p) => pageOut(p.week, p)), series: series.results.map(seriesOut), away: away.results.map((r) => r.id) });
  }

  const match = path.match(/^\/api\/(items|series|tags|events|notes|media)\/([\w-]{1,64})$/);
  if (match) {
    const [, kind, id] = match;
    if (kind === 'media') {
      if (method === 'PUT') return json(200, await putMedia(request, env, id));
      if (method === 'GET') return getMedia(env, id);
    } else if (method === 'PUT') {
      const body = await readJson(request);
      const sent = sentOf(request, body);
      if (kind === 'items') return json(200, await putItem(env, id, sent, body));
      if (kind === 'series') return json(200, await putSeries(env, id, body));
      if (kind === 'tags') return json(200, await putTag(env, id, sent, body));
      if (kind === 'events') return json(200, await putEvent(env, id, sent, body));
      return json(200, await putNote(env, id, sent, body));
    } else if (method === 'DELETE') {
      const sent = sentOf(request);
      if (kind === 'items') return json(200, await deleteItem(env, id, sent));
      if (kind === 'tags') return json(200, await deleteTag(env, id, sent));
      if (kind !== 'series') return json(200, await softDelete(env, kind as 'events' | 'notes', id, sent));
      await deleteSeries(env, id, url.searchParams.get('from'));
      return json(200, { ok: true });
    }
  }

  const pageMatch = path.match(/^\/api\/pages\/(\d{4}-\d{2}-\d{2})$/);
  if (pageMatch && method === 'PUT') {
    if (!isDate(pageMatch[1])) throw new HttpError(400, 'not a date');
    return putPage(env, pageMatch[1], await readJson(request));
  }

  if (path === '/api/tags' && method === 'GET') return json(200, { tags: await listTags(env) });

  // Import from Teams (1.33): a meeting deleted in Bento is not added again unless asked.
  if (path === '/api/events/dropped' && method === 'GET') {
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (!isDate(from) || !isDate(to) || to < from) throw new HttpError(400, 'from and to must be dates');
    const rows = await env.DB.prepare("SELECT day, start_min, title FROM events WHERE deleted_at IS NOT NULL AND origin = 'teams' AND repeat = 'none' AND day BETWEEN ?1 AND ?2 LIMIT 500")
      .bind(from, to)
      .all<{ day: string; start_min: number | null; title: string }>();
    return json(200, { dropped: rows.results.map((r) => ({ day: r.day, start: r.start_min, title: r.title })) });
  }

  if (path === '/api/events' && method === 'GET') {
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (!isDate(from) || !isDate(to) || to < from) throw new HttpError(400, 'from and to must be dates');
    // Multi-day repeating all-day events (end_day set) can span up to 60 days past `until`.
    const rows = await env.DB.prepare(
      `SELECT * FROM events WHERE deleted_at IS NULL AND (
         (repeat = 'none' AND day <= ?2 AND COALESCE(end_day, day) >= ?1)
         OR (repeat != 'none' AND day <= ?2 AND (until IS NULL OR until >= ?1 OR (end_day IS NOT NULL AND until >= ?3)))
       ) ORDER BY day, start_min`,
    )
      .bind(from, to, addDays(from, -60))
      .all<EventRow>();
    return json(200, { events: rows.results.map(eventOut) });
  }

  if (path === '/api/notes' && method === 'GET') {
    const kind = url.searchParams.get('kind') || '';
    if (!NOTE_KINDS.has(kind)) throw new HttpError(400, 'kind must be meeting or achievement');
    const rows = await env.DB.prepare('SELECT * FROM notes WHERE kind = ? AND deleted_at IS NULL ORDER BY day DESC, created_at DESC LIMIT 5000').bind(kind).all<NoteRow>();
    return json(200, { notes: rows.results.map(noteOut) });
  }

  if (path === '/api/calendars' && method === 'GET') return json(200, { calendars: (await getCalendars(env)).map(calendarOut) });
  if (path === '/api/calendars' && method === 'POST') return json(200, await addCalendar(env, await readJson(request)));
  const calendar = path.match(/^\/api\/calendars\/([\w-]{1,64})(\/feed)?$/);
  if (calendar) {
    if (calendar[2] && method === 'GET') return calendarFeed(env, calendar[1]);
    if (!calendar[2] && method === 'PUT') return json(200, await putCalendar(env, calendar[1], await readJson(request)));
    if (!calendar[2] && method === 'DELETE') {
      await saveCalendars(env, (await getCalendars(env)).filter((c) => c.id !== calendar[1]));
      return json(200, { ok: true });
    }
  }

  if (path === '/api/plugins' && method === 'PUT') {
    const body = await readJson(request);
    return json(200, await putPlugins(env, sentOf(request, body), body));
  }
  if (path === '/api/prefs' && method === 'PUT') return json(200, await putPrefs(env, await readJson(request)));
  if ((path === '/api/event-tags' || path === '/api/event-roles') && method === 'PUT') {
    const body = await readJson(request);
    return json(200, await (path === '/api/event-tags' ? putEventTags : putEventRoles)(env, sentOf(request, body), body));
  }

  if (path === '/api/settings' && method === 'PUT') return json(200, await putSettings(env, await readJson(request)));

  if (path === '/api/export' && method === 'GET') {
    const [j, c, f, v] = await Promise.all([getJournal(env), getCycle(env), getFitness(env), getCanvasMeta(env)]);
    const data = await exportAll(env, j.inExport, c.inExport, f.inExport, v.inExport);
    return new Response(JSON.stringify(data, null, 2), {
      headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="bento-export-${data.exportedAt.slice(0, 10)}.json"`, 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/api/backup' && method === 'POST') return json(200, await runBackup(env));

  throw new HttpError(404, 'no such API route');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    const api = pathname.startsWith('/api/');
    try {
      // The sign-in is checked for the page too, not only for the data: see the top of this file.
      let email: string;
      try {
        email = await identify(request, env);
      } catch (err) {
        if (!(err instanceof AccessError)) throw err;
        if (api) return json(403, { error: `not signed in: ${err.message}` });
        return new Response('Bento: not signed in.', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
      if (!api) {
        const res = await env.ASSETS.fetch(request);
        // The files of the app under /assets/ have a mark of their content in their name: a new
        // build has new names. The browser keeps them and does not ask again at every start.
        // /ocr/ holds the Tesseract worker and model (6.7 MB): cached for a day, and guarded the
        // same way so a missing file never returns index.html.
        const isAsset = pathname.startsWith('/assets/');
        const isOcr = pathname.startsWith('/ocr/');
        // A file of the app that is not there (an old page asks for the files of its build, or a
        // start during a deploy) gets the page itself from the assets (single-page app): that is
        // no file to keep for a year. Until 1.24 the browser kept it, and Bento stayed on the
        // loading screen.
        if ((isAsset || isOcr) && (res.headers.get('Content-Type') ?? '').startsWith('text/html')) {
          return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
        }
        if ((isAsset || isOcr) && (res.status === 200 || res.status === 304)) {
          const kept = new Response(res.body, res);
          kept.headers.set('Cache-Control', isAsset ? 'private, max-age=31536000, immutable' : 'private, max-age=86400');
          return kept;
        }
        return res;
      }
      return await handleApi(request, env, email);
    } catch (err) {
      if (err instanceof HttpError) return json(err.status, { error: err.message });
      console.error(err);
      return json(500, { error: 'the server failed; see the Worker logs' });
    }
  },

  async scheduled(event: { cron?: string }, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    // Two clocks (wrangler.jsonc): Garmin every hour, the backup every night.
    if (event.cron === FITNESS_CRON) {
      ctx.waitUntil(
        fitnessHourly(env).catch((err) => {
          console.error('reading Garmin failed', err);
          throw err;
        }),
      );
      return;
    }
    ctx.waitUntil(
      runBackup(env).catch((err) => {
        console.error('nightly backup failed', err);
        throw err;
      }),
    );
  },
};
