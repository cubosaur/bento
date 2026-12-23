import { call, newId } from '../../lib/api';
import { mondayOf, todayIso } from '../../lib/dates';
import { own, pendingOf, queue, ready, Shadow } from '../../lib/outbox';
import { Signal } from '../../lib/signal';
import { Changes, copyGet, copyPut } from '../../lib/store';
import { remember } from '../../lib/undo';

/* The routines and what was done of them (worker/index.ts: consistency; tables `routines` and
 * `routine_marks`). All of it is in memory, with a copy on the device (lib/store.ts): the copy
 * shows at once, then what the server says, except what changed here since. Every change is saved
 * at once and is a step of Undo. What the page makes of it (the streak, the line) is stats.ts. */

export type Cadence = 'day' | 'week' | 'month';

export interface Routine {
  id: string;
  name: string;
  /** Every day, or `times` times a week or a month. */
  cadence: Cadence;
  times: number;
  sort: number;
  /** The day it was made: it counts from there (or from the first day that was marked). */
  first: string;
  /** The day it was deleted (null: it is there). The days before keep what was done then, so a
   *  delete does not change the streak that was. */
  until: string | null;
}

/** 1 done, 2 a rest day (the day counts without this routine). */
export type Mark = 1 | 2;
export type Marks = ReadonlyMap<string, Mark>;

export interface Data {
  routines: Routine[];
  /** By routine, then by day. */
  marks: ReadonlyMap<string, Marks>;
  /** A day counts for the streak from this share of its daily routines on, in percent. */
  target: number;
}

export const data = new Signal<Data>({ routines: [], marks: new Map(), target: 75 });
/** 'loading' until the copy or the server gave the routines; 'error': neither did. */
export const state = new Signal<'loading' | 'ready' | 'error'>('loading');

const COPY = 'routines';
const NO_MARKS: Marks = new Map();
const changes = new Changes();

export const marksOf = (d: Data, id: string): Marks => d.marks.get(id) ?? NO_MARKS;
const find = (id: string) => data.value.routines.find((r) => r.id === id);

let copyTimer = 0;
function set(next: Data): void {
  data.set(next);
  window.clearTimeout(copyTimer);
  copyTimer = window.setTimeout(() => copyPut(COPY, data.value), 500);
}

// ---------- what waits here, and other windows ----------

const shadow = new Shadow<Routine>();

function withRoutine(d: Data, r: Routine): Data {
  return { ...d, routines: d.routines.some((x) => x.id === r.id) ? d.routines.map((x) => (x.id === r.id ? r : x)) : [...d.routines, r] };
}
function withMark(d: Data, id: string, day: string, mark: Mark | null): Data {
  const list = new Map(marksOf(d, id));
  if (mark) list.set(day, mark);
  else list.delete(day);
  return { ...d, marks: new Map(d.marks).set(id, list) };
}
const markOf = (v: unknown): Mark | null => {
  const state = (v as { state?: number } | null)?.state;
  return state === 1 || state === 2 ? state : null;
};
/** What was read, with what this device changed and has not sent yet. */
function withWaiting(d: Data): Data {
  for (const r of pendingOf('routine:').values()) d = withRoutine(d, r as Routine);
  for (const [key, v] of pendingOf('routine-mark:')) {
    const [id, day] = key.split(':');
    d = withMark(d, id, day, markOf(v));
  }
  const target = pendingOf('map:routines').get('') as { target: number } | undefined;
  return target ? { ...d, target: target.target } : d;
}
own('routine:', {
  changes,
  as: (id) => `routine:${id}`,
  apply: (id, v) => {
    shadow.set(id, v as Routine);
    set(withRoutine(data.value, v as Routine));
  },
});
own('routine-mark:', {
  changes,
  as: (id) => `mark:${id}`,
  apply: (key, v) => {
    const [id, day] = key.split(':');
    set(withMark(data.value, id, day, markOf(v)));
  },
});
own('map:routines', { changes, as: () => 'target', apply: (_, v) => set({ ...data.value, target: (v as { target: number }).target }) });

// ---------- reading ----------

interface Answer {
  routines: Routine[];
  days: Record<string, { done: string[]; rest: string[] }>;
  target: number;
}

let answered = false;
let reading = false;

/** Read the routines: the copy on this device first (once), then the server. */
export async function load(): Promise<void> {
  if (reading) return;
  reading = true;
  const asked = performance.now();
  if (!answered && state.value !== 'ready') {
    void Promise.all([copyGet<Data>(COPY), ready]).then(([copy]) => {
      if (answered || state.value === 'ready' || !copy || !Array.isArray(copy.routines) || !(copy.marks instanceof Map)) return;
      shadow.saw(copy.routines);
      data.set(withWaiting(copy));
      state.set('ready');
    });
  }
  try {
    const out = await call<Answer>('/api/routines');
    answered = true;
    shadow.saw(out.routines.filter((r) => !changes.newer(`routine:${r.id}`, asked)));
    const here = data.value;
    const mine = new Map(here.routines.map((r) => [r.id, r]));
    const known = new Set(out.routines.map((r) => r.id));
    const routines = [...out.routines.map((r) => (changes.newer(`routine:${r.id}`, asked) ? (mine.get(r.id) ?? r) : r)), ...here.routines.filter((r) => !known.has(r.id) && changes.newer(`routine:${r.id}`, asked))];
    const marks = new Map<string, Map<string, Mark>>();
    for (const [id, d] of Object.entries(out.days)) marks.set(id, new Map<string, Mark>([...d.done.map((day) => [day, 1] as const), ...d.rest.map((day) => [day, 2] as const)]));
    for (const key of changes.newerIds(asked)) {
      const [kind, id, day] = key.split(':');
      if (kind !== 'mark') continue;
      const list = marks.get(id) ?? new Map<string, Mark>();
      const own = marksOf(here, id).get(day);
      if (own) list.set(day, own);
      else list.delete(day);
      marks.set(id, list);
    }
    set(withWaiting({ routines, marks, target: changes.newer('target', asked) ? here.target : out.target }));
    state.set('ready');
  } catch {
    // With routines on the page a miss is quiet (the save dot says when the server is away).
    if (state.value === 'loading') state.set('error');
  } finally {
    reading = false;
  }
}

// ---------- changes ----------

/** A routine as it is now (or as Undo puts it back): on the page and saved. */
function putRoutine(r: Routine): void {
  set(withRoutine(data.value, r));
  void queue(`routine:${r.id}`, { path: `/api/routines/${r.id}`, body: r, before: shadow.next(r) }, changes.begin(`routine:${r.id}`));
}

function putMark(id: string, day: string, mark: Mark | null): void {
  const before = { state: marksOf(data.value, id).get(day) ?? 0 };
  set(withMark(data.value, id, day, mark));
  void queue(`routine-mark:${id}:${day}`, { path: `/api/routines/${id}/day/${day}`, body: { state: mark ?? 0 }, before }, changes.begin(`mark:${id}:${day}`));
}

const lastSort = (cadence: Cadence) => data.value.routines.reduce((m, r) => (r.cadence === cadence ? Math.max(m, r.sort) : m), 0);

export function addRoutine(name: string, cadence: Cadence): void {
  const today = todayIso();
  const r: Routine = { id: newId(), name, cadence, times: 1, sort: lastSort(cadence) + 1, first: today, until: null };
  putRoutine(r);
  // (Taken back: deleted on the day it was made, so it counts for no day.)
  remember('new routine', () => putRoutine({ ...r, until: today }), () => putRoutine(r));
}

export function changeRoutine(id: string, change: Partial<Routine>, label: string, alone = false): void {
  const before = find(id);
  if (!before) return;
  const next = { ...before, ...change };
  if (JSON.stringify(next) === JSON.stringify(before)) return;
  putRoutine(next);
  remember(label, () => putRoutine(before), () => putRoutine(next), alone);
}

export const deleteRoutine = (id: string): void => changeRoutine(id, { until: todayIso() }, 'delete');

/** The most times a routine can be set to in a day, a week or a month. */
export const MOST_TIMES: Record<Cadence, number> = { day: 1, week: 6, month: 10 };

/** The routines of a cadence that are there, in their order. */
export const listOf = (d: Data, cadence: Cadence): Routine[] => d.routines.filter((r) => r.cadence === cadence && !r.until).sort((a, b) => a.sort - b.sort || a.first.localeCompare(b.first));

/** Dragged to another place: in this group, before this one (null: last). In another group it keeps
 *  its times as far as they go there. One that becomes daily counts as daily from today on: the
 *  days before, when nobody asked for it every day, are not days that were missed. */
export function moveRoutine(id: string, cadence: Cadence, before: string | null): void {
  const r = find(id);
  if (!r) return;
  const list = listOf(data.value, cadence).filter((x) => x.id !== id);
  const to = list.findIndex((x) => x.id === before);
  list.splice(to < 0 ? list.length : to, 0, r);
  const group: Partial<Routine> = r.cadence === cadence ? {} : { cadence, times: Math.min(r.times, MOST_TIMES[cadence]), first: cadence === 'day' ? todayIso() : r.first };
  // Numbered again: only the ones whose place changed are saved, all in one step of Undo.
  list.forEach((x, i) => changeRoutine(x.id, x.id === id ? { ...group, sort: i + 1 } : { sort: i + 1 }, 'move'));
}

/** What a day of a routine is: done, a rest day, or nothing. */
export function setMark(id: string, day: string, mark: Mark | null): void {
  const before = marksOf(data.value, id).get(day) ?? null;
  if (before === mark) return;
  putMark(id, day, mark);
  const label = mark === 2 || (!mark && before === 2) ? 'rest day' : 'tick';
  remember(label, () => putMark(id, day, before), () => putMark(id, day, mark));
}

/** The first day of the week or the month that a day is in (of a daily routine: the day). */
export const periodOf = (cadence: Cadence, day: string): string => (cadence === 'day' ? day : cadence === 'week' ? mondayOf(day) : `${day.slice(0, 7)}-01`);

/** The days a routine was done in the period (day, week, month) that this day is in, the last one last. */
export function doneIn(d: Data, r: Routine, day: string): string[] {
  const from = periodOf(r.cadence, day);
  const out: string[] = [];
  for (const [at, mark] of marksOf(d, r.id)) if (mark === 1 && periodOf(r.cadence, at) === from) out.push(at);
  return out.sort();
}

/** The share of a day that counts for the streak (Settings), for all devices. */
export function setTarget(target: number): void {
  set({ ...data.value, target });
  void queue('map:routines', { path: '/api/routines/target', body: { target } }, changes.begin('target'));
}
