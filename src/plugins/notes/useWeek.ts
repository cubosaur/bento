import { learnTag } from '../../lib/tagMemory';
import { useCallback, useEffect, useRef, useState } from 'react';
import { pastWith, repeatsOn } from '../../../shared/series';
import { api, ApiError, newId, type Item, type ItemState, type Rule, type Series, type WeekData, type WeekPage } from '../../lib/api';
import { addDays, mondayOf, todayIso } from '../../lib/dates';
import { beforeLeave } from '../../lib/desktop';
import { draft, draftsOf, onBack, onWindows, own, pendingOf, queue, ready, Shadow, tellWindows } from '../../lib/outbox';
import { settled, track, unsaved } from '../../lib/saver';
import { Signal } from '../../lib/signal';
import { Changes, copyGet, copyKeys, copyPut, copyPutAll, whenIdle } from '../../lib/store';
import { remember } from '../../lib/undo';
import { mergeNotes, parseNotes, serializeNotes } from './weekNotes';

/* How a week gets on the page (version 1.11).
 *
 * 1. From memory, when this week was shown before since Bento opened: at once.
 * 2. Else from the copy on this device (lib/store.ts): in a few milliseconds.
 * 3. In both cases the server is asked too, and its answer replaces what is shown. Only what
 *    this device changed after the question was sent stays as it is here (Changes).
 * After the week of today, the weeks around it are fetched one after the other, the nearest
 * first, so a step to the next week shows at once. Once a day all weeks come into the copy, so every
 * week opens without a connection too. The tasks of a repeat are then worked out here (withRepeats),
 * and what was changed waits in the list of changes (lib/outbox.ts). */

/** The weekly notes are saved this long after the last change. */
const PAGE_DELAY_MS = 800;
/** This many weeks before and after the week of today are fetched ahead. */
const AHEAD_WEEKS = 4;
/** All weeks are read again for the copy on this device after this long. */
const ALL_MS = 20 * 3_600_000;
/** A week the server gave less than this long ago is not asked for again when it is opened. */
const FRESH_MS = 15_000;
/** Back in the window after this long: the week is asked for again. */
const BACK_MS = 60_000;

/** The notes of one week as this device has them, and what the server last had. */
interface PageState {
  week: string;
  body: string;
  revision: number;
  dirty: boolean;
  timer: number;
  /** When the last save finished (performance.now()). */
  savedAt: number;
  /** What the server has, as far as this device knows: this goes into the copy. */
  known: { body: string; revision: number };
}

/** One week in memory. */
interface WeekMem {
  /** False until the copy or the server gave the week (it then only holds what was added meanwhile). */
  ready: boolean;
  items: Item[];
  series: Series[];
  page: PageState;
  /** When the server last gave it (Date.now()); 0: never since Bento opened. */
  at: number;
}

/** One week in the copy on this device. */
interface WeekCopy {
  items: Item[];
  series: Series[];
  body: string;
  revision: number;
}

/** Notes that are not on the server yet, and what they were made from (kept over a restart). */
interface PageDraft {
  body: string;
  known: { body: string; revision: number };
}

/** The notes of a week as they were given; with changes of this device that still wait: those. */
function newPage(week: string, body: string, revision: number): PageState {
  const mine = draftsOf<PageDraft>('page:').find(([w]) => w === week)?.[1];
  return mine ? { week, body: mine.body, revision: mine.known.revision, dirty: true, timer: 0, savedAt: 0, known: mine.known } : { week, body, revision, dirty: false, timer: 0, savedAt: 0, known: { body, revision } };
}

const weeks = new Map<string, WeekMem>();
const itemChanges = new Changes();
const shadow = new Shadow<Item>();
/** The page that shows a week hears when that week changed (body: the notes are other notes now). */
let onWeek: ((week: string, mem: WeekMem, body: boolean) => void) | null = null;
/** The week on the page now (null: the page of the week is not open). */
let weekOnPage: (() => string) | null = null;

function memOf(week: string): WeekMem {
  let mem = weeks.get(week);
  if (!mem) {
    mem = { ready: false, items: [], series: [], page: newPage(week, '', 0), at: 0 };
    weeks.set(week, mem);
  }
  return mem;
}

// ---------- the copy on this device ----------

const writers = new Map<string, number>();
/** Counts up with every change of a week in memory (lib/widget.ts: the widgets of the phone). */
export const weekChanged = new Signal(0);

function writeCopy(week: string): void {
  const timer = writers.get(week);
  if (timer) window.clearTimeout(timer);
  writers.delete(week);
  const mem = weeks.get(week);
  if (mem?.ready) copyPut(`week:${week}`, { items: mem.items, series: mem.series, body: mem.page.known.body, revision: mem.page.known.revision } satisfies WeekCopy);
}

/** The week changed: its copy is written a moment later. */
function keep(week: string): void {
  weekChanged.set(weekChanged.value + 1);
  if (writers.has(week)) return;
  writers.set(week, window.setTimeout(() => writeCopy(week), 400));
}

// Before the window closes: the copies that still wait are written now.
beforeLeave.add(() => {
  for (const week of [...writers.keys()]) writeCopy(week);
});

const copies = new Map<string, Promise<WeekCopy | undefined>>();

/** Read the copy of a week. main.tsx asks for the week of today before the app is on the page. */
export function primeWeek(week: string): Promise<WeekCopy | undefined> {
  let read = copies.get(week);
  if (!read) {
    // (What was changed before a restart is known by then.)
    read = Promise.all([copyGet<WeekCopy>(`week:${week}`), readRepeats(), ready]).then(([c]) => c);
    copies.set(week, read);
  }
  return read;
}

function fromCopy(week: string, copy: WeekCopy): void {
  const mem = memOf(week);
  if (mem.ready || !Array.isArray(copy.items)) return;
  const ids = new Set(copy.items.map((i) => i.id));
  shadow.saw(copy.items);
  mem.items = withRepeats(week, withWaiting(week, [...copy.items, ...mem.items.filter((i) => !ids.has(i.id))]));
  mem.series = repeats.rules.length ? repeats.rules : (copy.series ?? []);
  if (!mem.page.dirty && !unsaved(`page:${week}`)) mem.page = newPage(week, copy.body ?? '', copy.revision ?? 0);
  mem.ready = true;
  weekChanged.set(weekChanged.value + 1);
  onWeek?.(week, mem, true);
}

// ---------- all weeks, for later without a connection ----------

let allAt = 0;

/** Read all weeks into the copy on this device, quietly. */
async function keepAll(): Promise<void> {
  allAt ||= (await copyGet<{ at: number }>('weeks:all'))?.at ?? 0;
  if (Date.now() - allAt < ALL_MS || document.visibilityState !== 'visible') return;
  const asked = performance.now();
  const all = await api.allWeeks();
  allAt = Date.now();
  await readRepeats();
  if (!unsaved('series:')) setRepeats({ rules: all.series, stops: {}, away: [...new Set([...all.away, ...repeats.away])] });
  const by = new Map<string, WeekCopy>();
  const of = (week: string) => {
    let c = by.get(week);
    if (!c) by.set(week, (c = { items: [], series: [], body: '', revision: 0 }));
    return c;
  };
  for (const i of all.items) if (!itemChanges.newer(i.id, asked)) of(mondayOf(i.day)).items.push(i);
  for (const p of all.pages) Object.assign(of(p.week), { body: p.body, revision: p.revision });
  // (A week in the memory writes its own copy.)
  const here = (key: string) => weeks.get(key.slice(5))?.ready;
  const old = (await copyKeys()).filter((k) => k.startsWith('week:') && !by.has(k.slice(5)) && !here(k));
  await copyPutAll([...[...by].map(([week, c]): [string, unknown] => [`week:${week}`, c]).filter(([k]) => !here(k)), ...old.map((k): [string, null] => [k, null]), ['weeks:all', { at: allAt }]]);
  for (const week of by.keys()) if (!weeks.get(week)?.ready) copies.delete(week);
}
const keepAllSoon = () => whenIdle(() => void keepAll().catch(() => undefined));
window.setTimeout(keepAllSoon, 9000);
window.setInterval(keepAllSoon, 30 * 60_000);
onBack(() => window.setTimeout(keepAllSoon, 5000));

// ---------- the tasks of a repeat ----------

/** The repeats, as this device last knew them: enough to work out their tasks. */
interface Repeats {
  rules: Series[];
  /** Stopped here, not yet at the server: from which day on. */
  stops: Record<string, string>;
  away: string[];
}
let repeats: Repeats = { rules: [], stops: {}, away: [] };
let repeatsRead: Promise<void> | null = null;
function readRepeats(): Promise<void> {
  return (repeatsRead ??= copyGet<Repeats>('repeats').then((c) => {
    if (c && Array.isArray(c.rules) && !repeats.rules.length) repeats = { rules: c.rules, stops: c.stops ?? {}, away: [...new Set([...(c.away ?? []), ...repeats.away])] };
  }));
}
function setRepeats(next: Repeats): void {
  repeats = next;
  copyPut('repeats', repeats);
}

/** A task of a repeat has the id "<repeat>-<day>": this one was deleted or moved. */
function wentAway(item: Item | null | undefined): void {
  if (!item?.seriesId || !item.id.startsWith(`${item.seriesId}-`) || repeats.away.includes(item.id)) return;
  setRepeats({ ...repeats, away: [...repeats.away, item.id] });
}

/** The tasks of a week with the ones its repeats have there, as the server makes them. */
function withRepeats(week: string, items: Item[]): Item[] {
  if (!repeats.rules.length && !Object.keys(repeats.stops).length) return items;
  const by = new Map(items.map((i) => [i.id, i]));
  const away = new Set(repeats.away);
  const parents = new Set(items.map((i) => i.parentId));
  const untouched = (i: Item) => i.state === 'open' && i.id === `${i.seriesId}-${i.day}` && !parents.has(i.id);
  const gone = new Set<string>();
  const made: Item[] = [];
  for (const r of repeats.rules) {
    if (!r.firstDay || r.text === undefined) continue;
    const rule = { ...r, weekdays: r.weekdays.join(','), firstDay: r.firstDay, past: r.past ?? [] };
    for (let day = week; day <= addDays(week, 6); day = addDays(day, 1)) {
      const id = `${r.id}-${day}`;
      const have = by.get(id);
      const on = repeatsOn(rule, day);
      if (on && !have && !away.has(id)) made.push({ id, day, text: r.text, state: 'open', parentId: null, sort: r.sort ?? 0, tagId: r.tagId ?? null, seriesId: r.id });
      // (Before the day the rule was set on, other rules may have made it.)
      else if (!on && have && day > r.anchor && untouched(have)) gone.add(id);
    }
  }
  for (const i of items) if (i.seriesId && repeats.stops[i.seriesId] && i.day > repeats.stops[i.seriesId] && untouched(i)) gone.add(i.id);
  if (!made.length && !gone.size) return items;
  shadow.saw(made);
  return [...items.filter((i) => !gone.has(i.id)), ...made];
}

/** The repeats changed: the weeks in the memory show their tasks. */
function drawRepeats(from: string): void {
  for (const [week, mem] of weeks) {
    if (week < from || !mem.ready) continue;
    mem.items = withRepeats(week, mem.items);
    mem.series = repeats.rules;
    keep(week);
    onWeek?.(week, mem, false);
  }
}

// ---------- what waits, and other windows ----------

const itemOf = (v: unknown): Item => {
  const { spread: _, ...item } = v as Item & { spread?: boolean };
  return item;
};
const inWeek = (week: string, day: string) => mondayOf(day) === week;

/** The tasks of a week as they were read, with what this device changed and has not sent yet. */
function withWaiting(week: string, items: Item[]): Item[] {
  const waits = pendingOf('item:');
  if (!waits.size) return items;
  const out = items.filter((i) => !waits.has(i.id) && !(i.parentId && waits.get(i.parentId) === null));
  for (const v of waits.values()) if (v && inWeek(week, (v as Item).day)) out.push(itemOf(v));
  return out;
}

/** A task is so now (null: gone), and saved already: another window changed it, or the server put
 *  the changes of two devices together. */
function placeItem(id: string, item: Item | null): void {
  shadow.set(id, item);
  for (const [week, mem] of weeks) {
    const was = mem.items.find((i) => i.id === id);
    const here = !!item && mem.ready && inWeek(week, item.day);
    if (!was && !here) continue;
    mem.items = [...mem.items.filter((i) => i.id !== id && (item || i.parentId !== id)), ...(here ? [item] : [])];
    keep(week);
    onWeek?.(week, mem, false);
  }
}
own('item:', { changes: itemChanges, apply: (id, v) => placeItem(id, v ? itemOf(v) : null) });

/** Another window changed the repeats, or read weeks anew. */
onWindows('repeats', (data) => {
  const { state, from, read } = data as { state: Repeats; from: string; read: boolean };
  repeats = state;
  drawRepeats(from);
  if (!read) return;
  for (const [week, m] of weeks) if (week >= from) m.at = 0;
  const shown = weekOnPage?.();
  if (shown && shown >= from) void ask(shown, true).catch(() => undefined);
});

/** Another window saves the weekly notes: they show here, or join what is written here. */
onWindows('page', (data) => {
  const { week, body, known, saved } = data as { week: string; body: string; known: PageDraft['known']; saved: boolean };
  const mem = weeks.get(week);
  if (!mem?.ready) return;
  const p = mem.page;
  if (!p.dirty && !unsaved(`page:${week}`)) {
    if (saved) {
      p.known = known;
      p.revision = known.revision;
    }
  } else body !== p.body && (p.dirty = true);
  const next = p.dirty ? serializeNotes(mergeNotes(parseNotes(p.body), parseNotes(body), parseNotes(p.known.body), newId)) : body;
  if (next === p.body) return;
  p.body = next;
  keep(week);
  onWeek?.(week, mem, true);
});

// Notes that were not saved before a restart are saved now.
void ready.then(() => {
  for (const [week] of draftsOf<PageDraft>('page:')) {
    const mem = memOf(week);
    if (!mem.page.dirty) mem.page = newPage(week, '', 0);
    void savePageOf(mem.page);
  }
});

// ---------- the weekly notes ----------

/** The page that shows a week hears when notes it shows were merged with those of another device. */
let onMerged: ((p: PageState) => void) | null = null;

/** Save the notes of a week, when they changed. Another device that saved first: what both have
 *  is kept (mergeNotes), never one of them dropped. */
async function savePageOf(p: PageState): Promise<void> {
  if (p.timer) window.clearTimeout(p.timer);
  p.timer = 0;
  if (!p.dirty) return;
  p.dirty = false;
  draft(`page:${p.week}`, { body: p.body, known: p.known } satisfies PageDraft);
  tellWindows('page', { week: p.week, body: p.body, known: p.known, saved: false });
  await track(
    `page:${p.week}`,
    async () => {
      // The newest notes at the time of the save (also when a failed save is tried again).
      const body = p.body;
      try {
        const saved = await api.putPage(p.week, body, p.revision);
        p.revision = saved.revision;
        p.known = { body, revision: saved.revision };
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 409) throw err;
        const server = (err.body as { page: WeekPage }).page;
        // The notes here now (also what was typed while the first try was on its way).
        const here = p.body;
        const merged = serializeNotes(mergeNotes(parseNotes(here), parseNotes(server.body), parseNotes(p.known.body), newId));
        const changed = merged !== here;
        const saved = await api.putPage(p.week, merged, server.revision);
        p.revision = saved.revision;
        p.known = { body: merged, revision: saved.revision };
        if (p.body === here) p.body = merged;
        else {
          // Typed while the merged notes were saved: that stays too, and is saved next.
          p.body = serializeNotes(mergeNotes(parseNotes(p.body), parseNotes(merged), parseNotes(here), newId));
          p.dirty = true;
          saveSoon(p);
        }
        if (changed) onMerged?.(p);
      }
      if (!p.dirty) draft(`page:${p.week}`, null);
      tellWindows('page', { week: p.week, body: p.known.body, known: p.known, saved: true });
      keep(p.week);
    },
    (saved) => {
      if (saved) p.savedAt = performance.now();
    },
  );
}

function saveSoon(p: PageState): void {
  if (p.timer) window.clearTimeout(p.timer);
  p.timer = window.setTimeout(() => void savePageOf(p), PAGE_DELAY_MS);
}

/** Put notes into a week (Undo and Redo of the weekly notes, also of a week that is not on the
 *  page): saved as any change, and shown when that week is on the page. */
export function setWeekNotes(week: string, body: string): void {
  const mem = memOf(week);
  const p = mem.page;
  if (p.body === body) return;
  p.body = body;
  p.dirty = true;
  saveSoon(p);
  onWeek?.(week, mem, true);
}

/** The notes of a week as this device has them now. */
export const weekNotesBody = (week: string): string => memOf(week).page.body;

// Before the window closes or Bento updates: the notes of every week that waits are saved now.
beforeLeave.add(() => Promise.all([...weeks.values()].map((m) => savePageOf(m.page))).then(() => undefined));

// ---------- the server ----------

/** The answer of the server for a week, asked at `asked`: it replaces what is in memory, but
 *  what this device changed since then stays. */
function fromServer(week: string, data: WeekData, asked: number): WeekMem {
  const mem = memOf(week);
  const mine = new Map(mem.items.map((i) => [i.id, i]));
  const theirs = new Set(data.items.map((i) => i.id));
  shadow.saw(data.items.filter((i) => !itemChanges.newer(i.id, asked)));
  mem.items = withWaiting(week, [
    // Changed here since: as it is here (or gone, when it was deleted here).
    ...data.items.flatMap((i) => (itemChanges.newer(i.id, asked) ? (mine.has(i.id) ? [mine.get(i.id)!] : []) : [i])),
    // Made or moved here since.
    ...mem.items.filter((i) => !theirs.has(i.id) && itemChanges.newer(i.id, asked)),
  ]);
  if (unsaved('series:')) mem.items = withRepeats(week, mem.items);
  else if (data.series && JSON.stringify(data.series) !== JSON.stringify(repeats.rules)) setRepeats({ rules: data.series, stops: {}, away: repeats.away });
  mem.series = unsaved('series:') ? repeats.rules : (data.series ?? []);
  let body = !mem.ready;
  const page = mem.page;
  const waits = page.dirty || unsaved(`page:${week}`);
  if (!mem.ready && !waits) mem.page = newPage(week, data.page.body, data.page.revision);
  else if (!waits && page.savedAt < asked) {
    // The notes were not changed here since: the notes of the server.
    if (page.body !== data.page.body) {
      body = true;
      page.body = data.page.body;
    }
    page.revision = data.page.revision;
    page.known = { body: data.page.body, revision: data.page.revision };
  }
  mem.ready = true;
  mem.at = Date.now();
  keep(week);
  onWeek?.(week, mem, body);
  return mem;
}

const asking = new Map<string, Promise<WeekMem>>();

/** Ask the server for a week. Two questions for the same week at once are one; `again`: a new
 *  question after the one that runs (it was sent before something was saved). */
function ask(week: string, again = false): Promise<WeekMem> {
  const running = asking.get(week);
  if (running && !again) return running;
  const go = (): Promise<WeekMem> => {
    const asked = performance.now();
    return api.week(week).then((data) => fromServer(week, data, asked));
  };
  const next: Promise<WeekMem> = (running ? running.then(go, go) : go()).finally(() => {
    if (asking.get(week) === next) asking.delete(week);
  });
  asking.set(week, next);
  return next;
}

let ahead: string[] = [];
let fetching = false;

/** Fetch the weeks around a week, the nearest first, one after the other and only while the
 *  page has nothing else to do. */
function fetchAhead(center: string, reach: number): void {
  for (let n = 1; n <= reach; n++) for (const week of [addDays(center, 7 * n), addDays(center, -7 * n)]) if (!ahead.includes(week)) ahead.push(week);
  if (fetching) return;
  fetching = true;
  const next = (): void => {
    const week = ahead.shift();
    if (!week || document.visibilityState !== 'visible') {
      ahead = [];
      fetching = false;
      return;
    }
    const mem = weeks.get(week);
    if (mem?.ready && Date.now() - mem.at < 5 * 60_000) return next();
    whenIdle(() => void ask(week).then(
      () => window.setTimeout(next, 250),
      // No connection: the rest waits for the next time.
      () => {
        ahead = [];
        fetching = false;
      },
    ));
  };
  next();
}

/** Loads one week and saves every change at once. Changes show on screen before the server answers. */
/** A task with sub-tasks follows them (1.44): it is done when each of them is
 *  done or dropped (one done at least), and open again when one of them is open. `ids`: the tasks
 *  to look at, after a change of their sub-tasks (a tick, a new one, one more or one less). Gives
 *  the list with those tasks set, and the ones that changed. Not the other way round: a task that
 *  is opened by hand keeps its ticked sub-tasks. */
function settle(all: Item[], ids: (string | null | undefined)[]): { list: Item[]; changed: Item[] } {
  const changed: Item[] = [];
  for (const id of new Set(ids)) {
    const task = id ? all.find((i) => i.id === id) : undefined;
    const subs = task ? all.filter((i) => i.parentId === task.id) : [];
    if (!task || !subs.length) continue;
    const state: ItemState = subs.some((i) => i.state === 'open') ? (task.state === 'done' ? 'open' : task.state) : subs.some((i) => i.state === 'done') ? 'done' : task.state;
    if (state !== task.state) changed.push({ ...task, state });
  }
  if (!changed.length) return { list: all, changed };
  const by = new Map(changed.map((i) => [i.id, i]));
  return { list: all.map((i) => by.get(i.id) ?? i), changed };
}

/** A copy of a task (1.67) that has no sub-task any more goes away: it was made
 *  only to hold the sub-tasks that were moved to its day. `ids`: the tasks a sub-task left. Gives
 *  the list without them, and the ones that went. A task of its own always stays. */
function prune(all: Item[], ids: (string | null | undefined)[]): { list: Item[]; gone: Item[] } {
  const gone = all.filter((t) => ids.includes(t.id) && t.copyOf && !t.parentId && !all.some((i) => i.parentId === t.id));
  if (!gone.length) return { list: all, gone };
  const out = new Set(gone.map((i) => i.id));
  return { list: all.filter((i) => !out.has(i.id)), gone };
}

/** Delete an item on the server. */
function dropItem(id: string, was?: Item | null): void {
  wentAway(was);
  shadow.set(id, null);
  void queue(`item:${id}`, { method: 'DELETE', path: `/api/items/${id}` }, itemChanges.begin(id));
}

/** Save an item. `also`: other items that the save changes on the server (the later tasks of a repeat). */
function saveItem(item: Item, spread = false, also: string[] = []): void {
  const done = [item.id, ...also].map((id) => itemChanges.begin(id));
  if (item.id !== `${item.seriesId}-${item.day}`) wentAway(item);
  void queue(`item:${item.id}`, { path: `/api/items/${item.id}`, body: spread ? { ...item, spread } : item, before: shadow.next(item) }, (ok) => done.forEach((d) => d(ok)));
}

type ItemChange = Partial<Pick<Item, 'text' | 'state' | 'parentId' | 'sort' | 'day' | 'tagId'>>;

/** Put tasks as they were (Undo) or as they became (Redo), 1.57: each id to its version, or away
 *  (null), in whatever week of the memory it is or goes, and saved. `spreadId`: the task whose
 *  text or tag went to the later tasks of its repeat: its version goes there too. */
function setItemsTo(versions: Map<string, Item | null>, spreadId?: string): void {
  const touched = new Set<string>();
  for (const [id, v] of versions) {
    let was: Item | undefined;
    for (const [week, mem] of weeks) {
      was ??= mem.items.find((i) => i.id === id);
      if (!mem.items.some((i) => i.id === id)) continue;
      mem.items = mem.items.filter((i) => i.id !== id);
      touched.add(week);
    }
    if (v) {
      const week = mondayOf(v.day);
      const mem = weeks.get(week);
      if (mem?.ready) {
        mem.items = [...mem.items, v];
        touched.add(week);
      }
      saveItem(v, v.id === spreadId);
    } else dropItem(id, was);
  }
  // The later weeks have other texts now: asked for again when opened.
  if (spreadId) for (const mem of weeks.values()) mem.at = 0;
  for (const week of touched) {
    keep(week);
    onWeek?.(week, weeks.get(week)!, false);
  }
}

/** The versions of these tasks in a list (null: not in it). */
const versionsIn = (ids: Iterable<string>, list: Item[]) => new Map([...new Set(ids)].map((id) => [id, list.find((i) => i.id === id) ?? null] as const));

/** A change of tasks, as one part of a step of Undo (lib/undo.ts): the versions before and after. */
function rememberItems(label: string, before: Map<string, Item | null>, after: Map<string, Item | null>, spreadId?: string): void {
  if ([...after].every(([id, v]) => JSON.stringify(v) === JSON.stringify(before.get(id) ?? null))) return;
  // A text is kept when its field is left: a step of its own (the click that left it is another one).
  remember(label, () => setItemsTo(before, spreadId), () => setItemsTo(after, spreadId), label === 'edit');
}

/** What a change of a task is, in a word for "Undo …". */
function itemLabel(item: Item, change: ItemChange): string {
  if (change.state !== undefined && change.state !== item.state) return change.state === 'dropped' || item.state === 'dropped' ? 'drop' : 'tick';
  if (change.text !== undefined && change.text !== item.text) return 'edit';
  if (change.tagId !== undefined && change.tagId !== item.tagId) return 'tag';
  return 'move';
}

/** What a change of one item makes of the items of its week: the item itself (`next`), the other
 *  items that change with it (`others`: its sub-tasks, the task it is under), and the list. The
 *  page of the week uses it (`update`), and a tick from outside it (`setItemState`). */
function changeItem(all: Item[], series: Series[], id: string, change: ItemChange): { item: Item; next: Item; list: Item[]; spread: boolean; also: string[]; others: Item[]; gone: Item[] } | null {
  const item = all.find((i) => i.id === id);
  if (!item) return null;
  const next = { ...item, ...change };
  // A sub-item takes the tag of its task when it becomes one (1.42).
  if (change.parentId && change.parentId !== item.parentId && change.tagId === undefined) next.tagId = all.find((i) => i.id === change.parentId)?.tagId ?? next.tagId;
  // A repeating task: its new text or tag is also for the open tasks after it (the Worker
  // does the same to the ones of other weeks).
  const spread = !!item.seriesId && series.some((s) => s.id === item.seriesId) && (next.text !== item.text || next.tagId !== item.tagId);
  const later = (i: Item) => spread && i.seriesId === item.seriesId && i.day > item.day && i.state === 'open';
  const also = all.filter(later).map((i) => i.id);
  // The sub-items of a task that gets another tag follow it, unless they had a tag of their own.
  const follows = (i: Item) => next.tagId !== item.tagId && !next.parentId && i.parentId === id && (i.tagId === item.tagId || i.tagId === null);
  // A task that is ticked ticks its open sub-tasks too (1.44; the dropped ones stay dropped).
  const ticks = (i: Item) => next.state === 'done' && item.state !== 'done' && !next.parentId && i.parentId === id && i.state === 'open';
  const kids: Item[] = [];
  const list = all.map((i) => {
    if (i.id === id) return next;
    if (later(i)) return { ...i, text: next.text, tagId: next.tagId };
    if (!follows(i) && !ticks(i)) return i;
    const to = { ...i, tagId: follows(i) ? next.tagId : i.tagId, state: ticks(i) ? ('done' as const) : i.state };
    kids.push(to);
    return to;
  });
  // A sub-task that is ticked, opened, dropped, or put under another task: its task follows.
  const s = next.state !== item.state || next.parentId !== item.parentId ? settle(list, [item.parentId, next.parentId]) : { list, changed: [] };
  // A sub-task that left a copy of a task (Shift+Tab): the copy goes when it is empty (1.67).
  const p = next.parentId !== item.parentId ? prune(s.list, [item.parentId]) : { list: s.list, gone: [] };
  const out = new Set(p.gone.map((i) => i.id));
  return { item, next, list: p.list, spread, also, others: [...kids, ...s.changed].filter((i) => !out.has(i.id)), gone: p.gone };
}

/** Tick or open a task from outside the page of the week (lib/widget.ts: a tick in a widget of
 *  the phone), in whatever week of the memory it is. False: no such task here. */
export function setItemState(id: string, state: ItemState): boolean {
  for (const [week, mem] of weeks) {
    if (!mem.ready || !mem.items.some((i) => i.id === id)) continue;
    const c = changeItem(mem.items, mem.series, id, { state });
    if (!c || c.item.state === state) return true;
    mem.items = c.list;
    saveItem(c.next);
    for (const i of c.others) saveItem(i);
    for (const i of c.gone) dropItem(i.id);
    keep(week);
    onWeek?.(week, mem, false);
    return true;
  }
  return false;
}

/** Apply or stop a repeat rule for an item in any week (works across week/tab changes for Undo). */
async function applyRepeat(id: string, day: string, sid: string, rule: Rule | null): Promise<void> {
  const from = mondayOf(day);
  const done = itemChanges.begin(id);
  await readRepeats();
  // Its tasks show at once, worked out here as the server does it.
  const item = weeks.get(from)?.items.find((i) => i.id === id);
  const known = repeats.rules.find((r) => r.id === sid);
  const others = repeats.rules.filter((r) => r.id !== sid);
  const { [sid]: _, ...stops } = repeats.stops;
  if (rule) {
    const past = pastWith(known?.firstDay ? { ...known, weekdays: known.weekdays.join(','), firstDay: known.firstDay, past: known.past ?? [] } : null, day);
    const next: Series = { id: sid, anchor: day, ...rule, text: item?.text ?? known?.text, tagId: item?.tagId ?? null, sort: item?.sort ?? known?.sort ?? 0, ...past };
    setRepeats({ ...repeats, rules: [...others, next], stops });
    const mem = weeks.get(from);
    if (mem) mem.items = mem.items.map((i) => (i.id === id ? { ...i, seriesId: sid } : i));
  } else setRepeats({ ...repeats, rules: others, stops: { ...stops, [sid]: day } });
  drawRepeats(from);
  tellWindows('repeats', { state: repeats, from, read: false });
  // The task itself is saved first (it may be new), then its rule.
  await settled(`item:${id}`);
  const saved = await queue(`series:${sid}`, rule ? { path: `/api/series/${sid}`, body: { itemId: id, ...rule }, alone: true } : { method: 'DELETE', path: `/api/series/${sid}?from=${day}`, alone: true }, done);
  if (!saved) return;
  // The later tasks of the repeat changed on the server: the weeks from here on are asked
  // for again (the one on the page now, the others when they are opened).
  for (const [week, m] of weeks) if (week >= from) m.at = 0;
  tellWindows('repeats', { state: repeats, from, read: true });
  const shown = weekOnPage?.();
  if (shown && shown >= from) await ask(shown, true).catch(() => undefined);
}
// What waited is at the server now: what it made of it shows.
onBack(() => {
  for (const m of weeks.values()) m.at = 0;
  const shown = weekOnPage?.();
  if (shown) window.setTimeout(() => void settledAll().then(() => ask(shown, true)).catch(() => undefined), 300);
});
const settledAll = async (): Promise<void> => {
  for (const end = Date.now() + 20_000; Date.now() < end && (unsaved('item:') || unsaved('series:')); ) await new Promise((r) => setTimeout(r, 200));
};

/** The tasks of a day as this device has them, outside a component; null: its week is not here. */
export function itemsOn(day: string): Item[] | null {
  const mem = weeks.get(mondayOf(day));
  return mem?.ready ? mem.items.filter((i) => i.day === day) : null;
}

/** Make a week right, quietly: asks the server unless its answer is younger than `maxAge` ms. */
export function freshWeek(week: string, maxAge: number): Promise<void> {
  const mem = weeks.get(week);
  if (mem?.ready && mem.at && Date.now() - mem.at < maxAge) return Promise.resolve();
  return ask(week).then(() => undefined);
}

/** A task from another page (a point of a meeting that becomes a task: the offer 'tasks.add' of
 *  index.tsx), on any day: at the end of that day. Gives its id. It works without the page of the
 *  week on screen; when that page shows the week of the day, the task shows there at once. */
export function addTaskOn(day: string, text: string, tagId: string | null): string {
  const week = mondayOf(day);
  const mem = weeks.get(week);
  const here = mem?.ready ? mem.items : null;
  // A day of a week that is not in memory: after all its tasks, in the order they were added.
  const last = here ? here.filter((i) => i.day === day && !i.parentId).reduce((m, i) => Math.max(m, i.sort), 0) : 1e6 + (Math.floor(Date.now() / 1000) % 1e6);
  const item: Item = { id: newId(), day, text, state: 'open', parentId: null, sort: last + 1, tagId, seriesId: null };
  rememberItems('new task', new Map([[item.id, null]]), new Map([[item.id, item]]));
  if (mem && here) {
    mem.items = [...here, item];
    keep(week);
    onWeek?.(week, mem, false);
  }
  saveItem(item);
  return item.id;
}

export function useWeek(start: string) {
  // The page of the week is drawn anew each time its tab is opened (it is a plugin: the shell
  // does not hold the week). A week that is in memory is there with the first paint.
  const [items, setItemsState] = useState<Item[]>(() => memOf(start).items);
  const itemsRef = useRef<Item[]>(items);
  /** The repeats that are on (repeat.ts). */
  const [series, setSeriesState] = useState<Series[]>(() => memOf(start).series);
  const seriesRef = useRef<Series[]>(series);
  const startRef = useRef(start);
  startRef.current = start;
  const [pageBody, setPageBody] = useState(() => memOf(start).page.body);
  const [pageVersion, setPageVersion] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** The week that is on the page now (null: none yet). */
  const [shown, setShown] = useState<string | null>(() => (memOf(start).ready ? start : null));
  const [notice, setNotice] = useState<string | null>(null);
  const pageRef = useRef<PageState>(memOf(start).page);

  const setItems = useCallback((next: Item[]) => {
    itemsRef.current = next;
    memOf(startRef.current).items = next;
    keep(startRef.current);
    setItemsState(next);
  }, []);

  const savePage = useCallback((page?: PageState) => savePageOf(page ?? pageRef.current), []);

  // Notes that were merged with those of another device: the page shows what both have.
  useEffect(() => {
    onMerged = (p) => {
      if (pageRef.current !== p) return;
      setPageBody(p.body);
      setPageVersion((v) => v + 1);
      setNotice('The notes of this week were also changed on another device. What both have is in the notes now.');
    };
    return () => {
      onMerged = null;
    };
  }, []);

  /** Put a week of the memory on the page. */
  const show = useCallback((week: string, mem: WeekMem, body: boolean) => {
    itemsRef.current = mem.items;
    setItemsState(mem.items);
    seriesRef.current = mem.series;
    setSeriesState(mem.series);
    pageRef.current = mem.page;
    if (body) {
      setPageBody(mem.page.body);
      setPageVersion((v) => v + 1);
    }
    if (mem.ready) setShown(week);
  }, []);

  useEffect(() => {
    onWeek = (week, mem, body) => {
      if (week !== startRef.current) return;
      show(week, mem, body);
    };
    weekOnPage = () => startRef.current;
    return () => {
      onWeek = null;
      weekOnPage = null;
    };
  }, [show]);

  useEffect(() => {
    let cancelled = false;
    const mem = memOf(start);
    setLoadError(null);
    show(start, mem, true);
    const copy = mem.ready ? null : primeWeek(start).then((c) => void (c && fromCopy(start, c)));
    const fresh = mem.ready && Date.now() - mem.at < FRESH_MS;
    (fresh ? Promise.resolve() : ask(start)).then(
      // The weeks around it come next: four each way for the week of today, else the two next to it.
      () => fetchAhead(start, start === mondayOf(todayIso()) ? AHEAD_WEEKS : 1),
      async (err) => {
        await copy;
        if (cancelled) return;
        // (With a copy the miss is quiet: the save dot says what waits. All weeks are kept, so one
        // without a copy has only what its repeats bring.)
        if (memOf(start).ready) return;
        if (allAt || (await copyGet('weeks:all'))) return void (!cancelled && fromCopy(start, { items: [], series: [], body: '', revision: 0 }));
        setLoadError(err instanceof ApiError ? err.message : 'this week could not be loaded');
      },
    );
    return () => {
      cancelled = true;
      void savePage(mem.page);
    };
  }, [start, show, savePage]);

  // Back in the window after a while: what another device changed shows.
  useEffect(() => {
    const back = () => {
      const mem = weeks.get(startRef.current);
      if (document.visibilityState === 'visible' && mem?.ready && Date.now() - mem.at > BACK_MS) void ask(startRef.current).catch(() => undefined);
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);

  // Before the window closes or Bento updates: save the weekly notes now.
  useEffect(() => {
    const now = () => savePage();
    beforeLeave.add(now);
    return () => void beforeLeave.delete(now);
  }, [savePage]);

  const save = saveItem;

  /** Items that went to a day of another week: when that week is in memory, they show there at once. */
  const toOtherWeek = useCallback((moved: Item[]) => {
    if (!moved.length) return;
    const week = mondayOf(moved[0].day);
    const mem = weeks.get(week);
    if (!mem?.ready || week === startRef.current) return;
    const ids = new Set(moved.map((i) => i.id));
    mem.items = [...mem.items.filter((i) => !ids.has(i.id)), ...moved];
    keep(week);
  }, []);

  /** A new task: at the end of its day (or of the sub-items of its parent), or right after the
   *  task `afterId` of that list. Gives its id. */
  const add = useCallback(
    (day: string, text: string, parentId: string | null = null, tagId: string | null = null, afterId: string | null = null): string => {
      const all = itemsRef.current;
      const siblings = all.filter((i) => i.day === day && i.parentId === parentId).sort((a, b) => a.sort - b.sort);
      const at = afterId ? siblings.findIndex((i) => i.id === afterId) : -1;
      // Between the task and the one after it; at the end, one more than the last.
      const sort = at < 0 ? siblings.reduce((m, i) => Math.max(m, i.sort), 0) + 1 : at === siblings.length - 1 ? siblings[at].sort + 1 : (siblings[at].sort + siblings[at + 1].sort) / 2;
      const item: Item = { id: newId(), day, text, state: 'open', parentId, sort, tagId, seriesId: null };
      // A new open sub-task: its task is not done any more.
      const s = settle([...all, item], [parentId]);
      const ids = [item.id, ...s.changed.map((i) => i.id)];
      rememberItems('new task', versionsIn(ids, all), versionsIn(ids, s.list));
      setItems(s.list);
      save(item);
      for (const p of s.changed) save(p);
      learnTag(text, tagId);
      return item.id;
    },
    [save, setItems],
  );

  const update = useCallback(
    (id: string, change: ItemChange) => {
      const all = itemsRef.current;
      const c = changeItem(all, seriesRef.current, id, change);
      if (!c) return;
      const { item, next, spread } = c;
      const ids = [id, ...c.also, ...c.others.map((i) => i.id), ...c.gone.map((i) => i.id)];
      rememberItems(itemLabel(item, change), versionsIn(ids, all), versionsIn(ids, c.list), spread ? id : undefined);
      setItems(c.list);
      save(next, spread, c.also);
      for (const i of c.others) save(i);
      for (const i of c.gone) dropItem(i.id);
      // The tag of a task was set, or its name changed: the next task with that name gets the tag.
      if (next.tagId && (next.tagId !== item.tagId || next.text !== item.text)) learnTag(next.text, next.tagId);
      // The weeks after this one in memory have the old text: they are asked for again when opened.
      if (spread) for (const [week, mem] of weeks) if (week > startRef.current) mem.at = 0;
    },
    [save, setItems],
  );

  const setState = useCallback(
    (id: string, state: ItemState) => {
      // (Ticked already: by its task, when several were ticked together.)
      if (itemsRef.current.find((i) => i.id === id)?.state !== state) update(id, { state });
    },
    [update],
  );

  const remove = useCallback(
    (id: string) => {
      const gone = itemsRef.current.find((i) => i.id === id);
      const kids = itemsRef.current.filter((i) => i.parentId === id);
      // The last open sub-task is deleted: its task is done when the others are.
      const s = settle(itemsRef.current.filter((i) => i.id !== id && i.parentId !== id), [gone?.parentId]);
      // The last sub-task of a copy of a task: the copy goes too (1.67).
      const p = prune(s.list, [gone?.parentId]);
      const out = new Set(p.gone.map((i) => i.id));
      const ids = [id, ...itemsRef.current.filter((i) => i.parentId === id).map((i) => i.id), ...s.changed.map((i) => i.id), ...out];
      rememberItems('delete', versionsIn(ids, itemsRef.current), versionsIn(ids, p.list));
      setItems(p.list);
      // (Its sub-tasks first: a change of one that still waits must not bring the task back.)
      for (const i of kids) dropItem(i.id, i);
      dropItem(id, gone);
      for (const c of s.changed) if (!out.has(c.id)) save(c);
      for (const i of p.gone) dropItem(i.id);
    },
    [setItems],
  );

  /** Move an item (with its sub-items) to another day, at the end of that day. A sub-task goes
   *  under its task on that day (1.66: until then it became a task of its own):
   *  a task with the same text there already (one an earlier move made, or the task itself when
   *  the sub-task comes back), else a copy of its task, made there for it. A copy that the
   *  sub-task leaves empty goes away (1.67). */
  const moveToDay = useCallback(
    (id: string, day: string) => {
      const all = itemsRef.current;
      const item = all.find((i) => i.id === id);
      if (!item || item.day === day) return;
      // A day of another week: its items are here only when that week is in memory.
      const shown = day >= startRef.current && day <= addDays(startRef.current, 6);
      const there = shown ? all : weeks.get(mondayOf(day))?.ready ? weeks.get(mondayOf(day))!.items : null;
      const tops = there?.filter((i) => i.day === day && !i.parentId) ?? [];
      // At the end of that day; a day not in memory: a number that is after all its tasks.
      const last = there ? tops.reduce((m, i) => Math.max(m, i.sort), 0) : 1e6 + (Math.floor(Date.now() / 1000) % 1e6);
      const parent = item.parentId ? all.find((i) => i.id === item.parentId) : undefined;
      /** The task the sub-task goes under on that day: one with the text of its task, or a copy. */
      let under: Item | null = null;
      let copy: Item | null = null;
      if (parent) {
        under = tops.find((i) => i.text.trim() === parent.text.trim()) ?? null;
        if (!under) {
          copy = { id: newId(), day, text: parent.text, state: 'open', parentId: null, sort: last + 1, tagId: parent.tagId, seriesId: null, copyOf: parent.copyOf ?? parent.id };
          under = copy;
        }
      }
      const subSort = under ? (there ?? []).filter((i) => i.parentId === under!.id).reduce((m, i) => Math.max(m, i.sort), 0) + 1 : 0;
      const moved = all.map((i) => (i.id === id ? { ...i, day, parentId: under?.id ?? null, sort: under ? subSort : last + 1 } : i.parentId === id ? { ...i, day } : i));
      if (copy && shown) moved.push(copy);
      // A sub-task that leaves: its task follows the ones that stay; the task it comes under
      // follows it (a copy is done when the sub-task is).
      const s0 = settle(moved, [item.parentId, shown ? under?.id : null]);
      // The copy it leaves, when it was its last sub-task: away.
      const p = prune(s0.list, [item.parentId]);
      const out = new Set(p.gone.map((i) => i.id));
      const s = { list: p.list, changed: s0.changed.filter((i) => !out.has(i.id)) };
      const group = s.list.filter((i) => i.id === id || i.parentId === id);
      /** The task it comes under, when that is on a day of another week: as it is after the move. */
      let away: Item | null = null;
      if (under && !shown) {
        const kids = [...(there ?? []).filter((i) => i.parentId === under!.id && i.id !== id), ...group.filter((i) => i.id === id)];
        const t = settle([under, ...kids], [under.id]);
        away = t.changed[0] ?? (copy ? copy : null);
      }
      const ids = [...group.map((i) => i.id), ...s.changed.map((i) => i.id), ...(copy ? [copy.id] : []), ...out];
      const before = versionsIn(ids, all);
      const after = versionsIn(ids, s.list);
      if (away) {
        before.set(away.id, copy ? null : under);
        after.set(away.id, away);
      }
      rememberItems('move', before, after);
      // Moving to another week: remove the moved task and its sub-tasks from this week's list so
      // no ghost copies stay in memory or in the copy of this week.
      const movedIds = shown ? null : new Set(group.map((i) => i.id));
      setItems(movedIds ? s.list.filter((i) => !movedIds.has(i.id)) : s.list);
      const toSave = new Map([...group, ...s.changed].map((i) => [i.id, i]));
      if (copy && shown && !toSave.has(copy.id)) toSave.set(copy.id, s.list.find((i) => i.id === copy!.id)!);
      if (away) toSave.set(away.id, away);
      for (const i of toSave.values()) save(i);
      for (const i of p.gone) dropItem(i.id);
      if (!shown) toOtherWeek(away ? [away, ...group] : group);
    },
    [save, setItems, toOtherWeek],
  );

  /** Drop an item (with its sub-items) at a place: on a day, at top level or under a parent,
   *  before the item beforeId of that list (null: at its end). `shown`: the ids of the tasks of
   *  that list in the order the page shows them. The tasks of a day stand in the order of their
   *  categories, not of `sort`: the list is numbered again in the order on the page, so the task
   *  lands where it was dropped (until 1.76 a drop at the end of a category often did nothing). */
  const place = useCallback(
    (id: string, day: string, parentId: string | null, beforeId: string | null, shown?: string[]) => {
      const all = itemsRef.current;
      const item = all.find((i) => i.id === id);
      if (!item || parentId === id) return;
      const onPage = (i: Item) => {
        const at = shown ? shown.indexOf(i.id) : -1;
        return at < 0 ? Infinity : at;
      };
      const list = all.filter((i) => i.id !== id && i.day === day && i.parentId === parentId).sort((a, b) => onPage(a) - onPage(b) || a.sort - b.sort);
      const at = beforeId ? list.findIndex((i) => i.id === beforeId) : -1;
      list.splice(at < 0 ? list.length : at, 0, item);
      // The list is numbered again from 1, so two items never have the same place.
      const order = new Map(list.map((i, n) => [i.id, n + 1]));
      // Under another task: it takes the tag of that task (1.42).
      const parentTag = parentId && parentId !== item.parentId ? all.find((i) => i.id === parentId)?.tagId : undefined;
      const changed: Item[] = [];
      const next = all.map((i) => {
        const to = i.id === id ? { ...i, day, parentId, sort: order.get(i.id)!, tagId: parentTag ?? i.tagId } : i.parentId === id ? { ...i, day } : order.has(i.id) ? { ...i, sort: order.get(i.id)! } : i;
        if (to.day !== i.day || to.parentId !== i.parentId || to.sort !== i.sort || to.tagId !== i.tagId) changed.push(to);
        return to;
      });
      // A sub-task that comes or leaves: the tasks follow their sub-tasks.
      const s = settle(next, parentId !== item.parentId ? [item.parentId, parentId] : []);
      // A copy of a task that this drag leaves empty goes away (1.67).
      const p = parentId !== item.parentId ? prune(s.list, [item.parentId]) : { list: s.list, gone: [] };
      const all2 = new Map(changed.map((i) => [i.id, i]));
      for (const c of s.changed) all2.set(c.id, c);
      for (const g of p.gone) all2.delete(g.id);
      if (!all2.size) return;
      const ids = [...all2.keys(), ...p.gone.map((i) => i.id)];
      rememberItems('move', versionsIn(ids, all), versionsIn(ids, p.list));
      setItems(p.list);
      for (const i of all2.values()) save(i);
      for (const i of p.gone) dropItem(i.id);
    },
    [save, setItems],
  );

  /** Make a task repeat by a rule (from its day on), change its rule, or stop it (null). The
   *  Worker makes and removes the later tasks; this week is read again to show them. */
  const setRepeat = useCallback(async (id: string, rule: Rule | null) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item || item.parentId) return;
    // Undo: the rule it had (or none) again, even from another week or tab (lib/undo.ts).
    const was = item.seriesId ? seriesRef.current.find((s) => s.id === item.seriesId) : undefined;
    const old: Rule | null = was ? { unit: was.unit, every: was.every, weekdays: was.weekdays, until: was.until } : null;
    const sid = item.seriesId ?? newId();
    remember('repeat', () => void applyRepeat(id, item.day, sid, old), () => void applyRepeat(id, item.day, sid, rule));
    await applyRepeat(id, item.day, sid, rule);
  }, []);

  /** Tab: make the item a sub-item of the top-level item above it. Shift+Tab: back to top level.
   *  Gives the task the item went under. `aboveId`: the task above it on the page (null: none).
   *  The tasks of a day stand in the order of their categories: until 1.76 Tab took the task
   *  made just before it, which could be in another category. */
  const indent = useCallback(
    (id: string, outdent: boolean, aboveId?: string | null): string | undefined => {
      const all = itemsRef.current;
      const item = all.find((i) => i.id === id);
      if (!item) return;
      if (outdent) {
        if (!item.parentId) return;
        const parent = all.find((i) => i.id === item.parentId);
        update(id, { parentId: null, sort: (parent?.sort ?? 0) + 0.5 });
        return;
      }
      if (item.parentId || all.some((i) => i.parentId === id)) return;
      const above =
        aboveId !== undefined
          ? all.find((i) => i.id === aboveId && i.id !== id && i.day === item.day && !i.parentId)
          : all.filter((i) => i.day === item.day && !i.parentId && i.sort < item.sort).sort((a, b) => b.sort - a.sort)[0];
      if (!above) return;
      const kids = all.filter((i) => i.parentId === above.id);
      update(id, { parentId: above.id, sort: kids.reduce((m, i) => Math.max(m, i.sort), 0) + 1 });
      return above.id;
    },
    [update],
  );

  /** The weekly notes changed on this device (the body is the saved form of the cards). */
  const editPage = useCallback((body: string) => {
    const p = pageRef.current;
    if (body === p.body) return;
    p.body = body;
    p.dirty = true;
    setPageBody(body);
    saveSoon(p);
  }, []);

  // Loading: the week asked for is not on the page yet (it comes from the copy or the server).
  return { items, series, pageBody, pageVersion, loading: shown !== start, loadError, notice, clearNotice: () => setNotice(null), add, update, setState, remove, moveToDay, place, setRepeat, indent, editPage, flushPage: () => savePage() };
}

export type Week = ReturnType<typeof useWeek>;
