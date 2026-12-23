/* Two devices change the same thing, one of them without a connection (src/lib/outbox.ts sends its
 * changes later). A save says which fields changed and how long ago, and the table `edits` keeps
 * when each field was changed last, so:
 *
 *  - different fields of one thing are both kept;
 *  - of the same field the later change is kept, whichever arrives first;
 *  - of a longer text, a list or a map changed on both, both changes are kept;
 *  - a change wins over a delete that was made before it.
 *
 * The times are the server's: a device says how long ago, never what its clock shows. A device's
 * own changes come in the order they were made, so its later one always counts. A save that says
 * nothing of this is a change of everything, now. */

import { mergeText } from '../shared/lines';
import type { D1, D1Stmt } from './db';

/** What a request says of its change. */
export interface Sent {
  /** When it was made (ms). */
  at: number;
  /** When each changed field was changed; null: all of them, at `at`. */
  fields: Record<string, number> | null;
  /** Fields as they were on that device before the change. */
  base: Record<string, unknown>;
  device: string;
}

const MAX_AGE_MS = 400 * 86_400_000;
const age = (v: unknown): number => (typeof v === 'number' && v > 0 ? Math.min(v, MAX_AGE_MS) : 0);

export function sentOf(request: { headers: { get(name: string): string | null } }, body?: Record<string, unknown>): Sent {
  const now = Date.now();
  let fields: Sent['fields'] = null;
  try {
    const ages = JSON.parse(request.headers.get('X-Bento-Ages') ?? 'null') as Record<string, unknown> | null;
    if (ages && typeof ages === 'object') fields = Object.fromEntries(Object.entries(ages).map(([f, a]) => [f, now - age(a)]));
  } catch {
    /* as a save that says nothing */
  }
  const base = body?._base;
  if (body) delete body._base;
  return {
    at: now - age(Number(request.headers.get('X-Bento-Age'))),
    fields,
    base: base && typeof base === 'object' && !Array.isArray(base) ? (base as Record<string, unknown>) : {},
    device: (request.headers.get('X-Bento-Device') ?? '').slice(0, 40),
  };
}

/** Field → when, and by which device. */
type Times = Record<string, [number, string]>;

async function timesOf(db: D1, kind: string, id: string): Promise<Times> {
  const row = await db.prepare('SELECT times FROM edits WHERE kind = ?1 AND id = ?2').bind(kind, id).first<{ times: string }>();
  try {
    return row ? (JSON.parse(row.times) as Times) : {};
  } catch {
    return {};
  }
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A list whose order says nothing: what was added or taken out on either side. */
export function mergeList(base: unknown, mine: unknown, theirs: unknown): string[] {
  const [b, m, t] = [base, mine, theirs].map((l) => new Set(Array.isArray(l) ? (l as string[]) : []));
  return [...new Set([...t, ...m])].filter((x) => (m.has(x) && t.has(x)) || (m.has(x) ? !b.has(x) : !b.has(x)));
}

/** A map: what was set, changed or taken out here (since `base`), in the map of the server. */
export function mergeMap<T>(base: unknown, mine: Record<string, T>, theirs: Record<string, T>): Record<string, T> {
  if (!base || typeof base !== 'object') return mine;
  const was = base as Record<string, T>;
  const out = { ...theirs };
  for (const k of new Set([...Object.keys(was), ...Object.keys(mine)])) {
    if (same(was[k], mine[k])) continue;
    if (k in mine) out[k] = mine[k];
    else delete out[k];
  }
  return out;
}

export interface How {
  /** Fields that only make sense together (the start and the end of an event). */
  together?: string[][];
  texts?: string[];
  lists?: string[];
}

export interface Merged {
  body: Record<string, unknown>;
  /** Keeps when the fields were changed: goes into the save. */
  keep: D1Stmt;
}

/** What to write: `mine` is the thing as the device sends it, `theirs` as the server has it (null:
 *  not there). */
export async function merge(db: D1, kind: string, id: string, sent: Sent, mine: Record<string, unknown>, theirs: Record<string, unknown> | null, how: How = {}): Promise<Merged> {
  const times = await timesOf(db, kind, id);
  const body = { ...mine };
  const taken = new Set((how.together ?? []).flat());
  const groups = [...(how.together ?? []), ...Object.keys(mine).filter((f) => !taken.has(f)).map((f) => [f])];
  for (const group of groups) {
    const changed = sent.fields ? group.filter((f) => f in sent.fields!) : group;
    if (!changed.length) {
      if (theirs) for (const f of group) if (f in theirs) body[f] = theirs[f];
      continue;
    }
    const at = Math.max(...changed.map((f) => sent.fields?.[f] ?? sent.at));
    const last = group.map((f) => times[f]).reduce<[number, string] | undefined>((a, b) => (b && (!a || b[0] > a[0]) ? b : a), undefined);
    const [f] = group;
    // (A device whose own change was the last one knew of it.)
    const other = !!theirs && f in theirs && !!last && last[1] !== sent.device;
    const later = !other || at >= last[0];
    if (other && f in sent.base && !same(theirs[f], sent.base[f]) && (how.texts?.includes(f) || how.lists?.includes(f))) {
      const both = how.lists?.includes(f) ? mergeList(sent.base[f], mine[f], theirs[f]) : typeof mine[f] === 'string' && typeof theirs[f] === 'string' ? mergeText(String(sent.base[f] ?? ''), mine[f], theirs[f]) : mine[f];
      body[f] = both;
    } else if (!later) for (const g of group) body[g] = theirs![g];
    if (later) for (const g of group) times[g] = [at, sent.device];
  }
  return {
    body,
    keep: db.prepare('INSERT OR REPLACE INTO edits (kind, id, times, updated_at) VALUES (?1, ?2, ?3, ?4)').bind(kind, id, JSON.stringify(times), new Date().toISOString()),
  };
}

/** May this delete go through, or did another device change one of them after it was asked for? */
export async function mayDelete(db: D1, kind: string, ids: string[], sent: Sent): Promise<boolean> {
  // (Asked for just now: what is there is what the person saw.)
  if (Date.now() - sent.at < 10_000) return true;
  for (const id of ids) if (Object.values(await timesOf(db, kind, id)).some(([at, device]) => at > sent.at && device !== sent.device)) return false;
  return true;
}
