import { useCallback, useEffect, useMemo } from 'react';
import { api, ApiError, type CalEvent } from '../../lib/api';
import { addDays, daysBetween, mondayOf, weekdayOf } from '../../lib/dates';
import { onBack, overlay, own, pendingOf, queue, ready, Shadow } from '../../lib/outbox';
import { Signal, toast, useSignal } from '../../lib/signal';
import { Changes, copyGet, copyPut, copyPutAll, whenIdle } from '../../lib/store';
import { learnRole, learnTag } from '../../lib/tagMemory';
import { remember } from '../../lib/undo';
import { useGoogleEvents } from './gcal';

/* The own events of Bento (until the plugins a part of src/plugins/notes/useWeek.ts). */

/** Back in the window after this long: the events are asked for again. */
const BACK_MS = 60_000;

/** True when the event (or one of its repeats) is on this day. */
export function occursOn(ev: CalEvent, day: string): boolean {
  // An all-day event over several days: each of its days, from each day it starts.
  const span = ev.start === null && ev.endDay && ev.endDay > ev.day ? Math.min(60, daysBetween(ev.day, ev.endDay)) : 0;
  for (let k = 1; k <= span; k++) if (startsOn(ev, addDays(day, -k))) return true;
  return startsOn(ev, day);
}

/** The event (or one of its repeats) starts on this day. */
function startsOn(ev: CalEvent, day: string): boolean {
  if (day < ev.day) return false;
  if (ev.repeat === 'none') return day === ev.day;
  if (ev.until && day > ev.until) return false;
  // A repeat that was changed on its own (an event of its own now) or deleted (1.38).
  if (ev.skip?.includes(day)) return false;
  switch (ev.repeat) {
    case 'daily':
      return true;
    case 'weekdays':
      return weekdayOf(day) < 5;
    case 'weekly':
      return weekdayOf(day) === weekdayOf(ev.day);
    case 'monthly':
      return day.slice(8) === ev.day.slice(8);
    case 'yearly':
      return day.slice(5) === ev.day.slice(5);
  }
}

/** The events of a day: all-day events first, then by start time. */
export function eventsOn(events: CalEvent[], day: string): CalEvent[] {
  return events.filter((e) => occursOn(e, day)).sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || a.title.localeCompare(b.title));
}

/* The events of Bento are in one list for all pages: those that can fall on the days lo..hi.
 * It starts with the copy on this device, then the server gives the days around the week that
 * shows (five weeks back, nine ahead); a week outside of them makes the list reach that far. */

const eventList = new Signal<CalEvent[]>([]);
const eventChanges = new Changes();
const shadow = new Shadow<CalEvent>();
/** Every event as the server has it and what waits here on top. */
const withWaiting = (list: CalEvent[]): CalEvent[] => overlay('event:', list, (v) => v as CalEvent);
/** The days the list is for, and when the server gave it (0: not yet). */
let evLo = '';
let evHi = '';
let evAt = 0;
let evAsking: { lo: string; hi: string; promise: Promise<void> } | null = null;
let evCopy: Promise<void> | null = null;
let evFailedAt = 0;
const EVENTS_BACK = 35;
const EVENTS_AHEAD = 63;

const keepEvents = () => copyPut('events', { list: eventList.value });

/* The list has the days around the ones that show. For the others, without a connection, all events
 * are kept too: read once a day (`events:all`), with what changed here since (`events:since`). */
const ALL_MS = 20 * 3_600_000;
let since: Record<string, CalEvent | null> = {};
const sinceRead = copyGet<Record<string, CalEvent | null>>('events:since').then((s) => void (since = { ...s, ...since }));
function changedSince(id: string, ev: CalEvent | null): void {
  since[id] = ev;
  copyPut('events:since', since);
}
async function keepAllEvents(): Promise<void> {
  if (document.visibilityState !== 'visible' || Date.now() - ((await copyGet<{ at: number }>('events:all'))?.at ?? 0) < ALL_MS) return;
  await sinceRead;
  since = {};
  const { events } = await api.events('1970-01-01', '2199-12-31');
  await copyPutAll([
    ['events:all', { at: Date.now(), list: events }],
    ['events:since', since],
  ]);
}
const keepAllSoon = () => whenIdle(() => void keepAllEvents().catch(() => undefined));
window.setTimeout(keepAllSoon, 11_000);
window.setInterval(keepAllSoon, 30 * 60_000);
onBack(() => window.setTimeout(keepAllSoon, 7000));

/** The server cannot be reached: the events of all days, as this device last knew them. */
async function allFromCopy(): Promise<void> {
  const [all] = await Promise.all([copyGet<{ list: CalEvent[] }>('events:all'), sinceRead]);
  if (!all || !Array.isArray(all.list)) return;
  const by = new Map(all.list.map((e) => [e.id, e]));
  for (const [id, ev] of Object.entries(since)) if (ev) by.set(id, ev);
  else by.delete(id);
  for (const e of eventList.value) by.set(e.id, e);
  shadow.saw([...by.values()].filter((e) => !eventList.value.includes(e)));
  const list = withWaiting([...by.values()]);
  if (list.length !== eventList.value.length) eventList.set(list);
}

/** An event is so now (null: gone), and saved already. */
function placeEvent(id: string, ev: CalEvent | null): void {
  shadow.set(id, ev);
  const all = eventList.value;
  eventList.set(!ev ? all.filter((e) => e.id !== id) : all.some((e) => e.id === id) ? all.map((e) => (e.id === id ? ev : e)) : [...all, ev]);
  keepEvents();
  changedSince(id, ev);
}
own('event:', { changes: eventChanges, apply: (id, v) => placeEvent(id, v as CalEvent | null) });

/** An own event into the list and saved; away from it and deleted. (Also for Undo and Redo.) */
function putEventHere(ev: CalEvent): void {
  const before = shadow.next(ev);
  placeEvent(ev.id, ev);
  // (The server keeps the days left out when none are sent: a list that was there is sent empty.)
  void queue(`event:${ev.id}`, { path: `/api/events/${ev.id}`, body: ev, before: before && { ...before, skip: before.skip ?? [] }, both: ['skip'] }, eventChanges.begin(ev.id));
}
function dropEventHere(id: string): void {
  placeEvent(id, null);
  void queue(`event:${id}`, { method: 'DELETE', path: `/api/events/${id}` }, eventChanges.begin(id));
}

/** What a change of an event is, in a word for "Undo …". */
function eventLabel(was: CalEvent, ev: CalEvent): string {
  if (was.tagId !== ev.tagId && was.role === ev.role && was.title === ev.title && was.day === ev.day && was.start === ev.start && was.end === ev.end) return 'tag';
  if (was.role !== ev.role && was.tagId === ev.tagId && was.title === ev.title && was.day === ev.day && was.start === ev.start && was.end === ev.end) return 'participation';
  if (was.title === ev.title && was.location === ev.location && (was.day !== ev.day || was.start !== ev.start || was.end !== ev.end)) return 'move';
  return 'event change';
}

/** Make the list right for the days from..to: asks the server when they are outside the days
 *  it has, or when its answer is older than a minute. */
async function needEvents(from: string, to: string): Promise<void> {
  evCopy ??= Promise.all([copyGet<{ list: CalEvent[] }>('events'), ready]).then(([copy]) => {
    if (!copy || !Array.isArray(copy.list) || evAt || eventList.value.length) return;
    shadow.saw(copy.list);
    eventList.set(withWaiting(copy.list));
  });
  const inside = evAt > 0 && from >= evLo && to <= evHi;
  if (inside && Date.now() - evAt < BACK_MS) return;
  if (evAsking) {
    // Share the in-flight request when it already covers from..to (also if it fails offline).
    if (from >= evAsking.lo && to <= evAsking.hi) return evAsking.promise;
    await evAsking.promise.catch(() => undefined);
    return needEvents(from, to);
  }
  const want = (a: string, b: string, first: boolean) => (!evAt ? b : first ? (a < b ? a : b) : a > b ? a : b);
  const lo = inside ? evLo : want(evLo, addDays(from, -EVENTS_BACK), true);
  const hi = inside ? evHi : want(evHi, addDays(to, EVENTS_AHEAD), false);
  const asked = performance.now();
  const promise = api
    .events(lo, hi)
    .then((data) => {
      const mine = new Map(eventList.value.map((e) => [e.id, e]));
      const waits = pendingOf('event:');
      const list = withWaiting(data.events);
      const theirs = new Set(list.map((e) => e.id));
      shadow.saw(data.events.filter((e) => !eventChanges.newer(e.id, asked)));
      // As for the items of a week: what was changed here since the question stays as it is here.
      eventList.set([
        ...list.flatMap((e) => (eventChanges.newer(e.id, asked) && !waits.has(e.id) ? (mine.has(e.id) ? [mine.get(e.id)!] : []) : [e])),
        ...eventList.value.filter((e) => !theirs.has(e.id) && eventChanges.newer(e.id, asked)),
      ]);
      evLo = lo;
      evHi = hi;
      evAt = Date.now();
      keepEvents();
    })
    .catch(async (err) => {
      await evCopy;
      await allFromCopy();
      throw err;
    })
    .finally(() => {
      if (evAsking?.promise === promise) evAsking = null;
    });
  evAsking = { lo, hi, promise };
  return promise;
}

/** Tells when the list of own events changed (lib/widget.ts). */
export const onOwnEvents = (fn: () => void): (() => void) => eventList.subscribe(fn);
/** The own events of a day, outside a component (reminders.ts). */
export const ownEventsOn = (day: string): CalEvent[] => eventsOn(eventList.value, day);
/** Make the list right for a day, quietly: the page may be out of view for hours (reminders.ts). */
export const refreshEvents = (day: string): Promise<void> => needEvents(day, day).catch(() => undefined);

/** The events that can fall on the days from..to, and saving them. */
export function useEvents(from: string, to: string) {
  const events = useSignal(eventList);

  useEffect(() => {
    let cancelled = false;
    const read = () =>
      needEvents(from, to).catch(async (err) => {
        await evCopy;
        // With a copy on the page, a miss is quiet: the week says that the server cannot be reached.
        // Several days of the same week share one fetch: tell once, not once a day.
        if (!cancelled && !eventList.value.length && Date.now() - evFailedAt > 2000) {
          evFailedAt = Date.now();
          toast(`The calendar could not be loaded: ${err instanceof ApiError ? err.message : 'no connection'}.`, true);
        }
      });
    void read();
    // Back in the window after a while: what another device changed shows.
    const back = () => document.visibilityState === 'visible' && void read();
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [from, to]);

  const save = useCallback((ev: CalEvent) => {
    const all = eventList.value;
    // The next event or task with this name gets this tag (lib/tagMemory.ts). Only when the tag
    // is set, not at each letter of a title that is typed.
    const before = all.find((e) => e.id === ev.id);
    if (ev.tagId && ev.title.trim() && (!before || before.tagId !== ev.tagId)) learnTag(ev.title, ev.tagId);
    if (ev.role && ev.title.trim() && (!before || before.role !== ev.role)) learnRole(ev.title, ev.role);
    // Undo puts it as it was, or takes a new one away (lib/undo.ts). An event that repeats and
    // left out no day comes from the server without `skip`, and the server keeps what it has
    // when none is sent: Undo sends the empty list (until 1.76 an undone "This event" came back
    // with the next read).
    const back = before && before.repeat !== 'none' && !before.skip ? { ...before, skip: [] } : before;
    if (!back) remember('new event', () => dropEventHere(ev.id), () => putEventHere(ev));
    else if (JSON.stringify(before) !== JSON.stringify(ev)) remember(eventLabel(back, ev), () => putEventHere(back), () => putEventHere(ev));
    putEventHere(ev);
  }, []);

  const remove = useCallback((id: string) => {
    const was = eventList.value.find((e) => e.id === id);
    if (was) remember('delete', () => putEventHere(was), () => dropEventHere(id));
    dropEventHere(id);
  }, []);

  // The events of the linked Google calendars come with them: shown, never saved.
  const google = useGoogleEvents(from, to);
  const all = useMemo(() => (google.length ? [...events, ...google] : events), [events, google]);

  return { events: all, save, remove };
}

/** The events of one day, own and of Google, for a place outside the calendar (the meetings next
 *  to a day of Notes: DayMeetings.tsx). The week of that day is read; the days of one week share
 *  the question and the answer. */
export function useDayEvents(day: string) {
  const week = mondayOf(day);
  const { events, save } = useEvents(week, addDays(week, 6));
  return { events: useMemo(() => eventsOn(events, day), [events, day]), save };
}
