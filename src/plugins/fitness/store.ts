import type { Activity, Curves, Parts } from '../../../worker/garmin';
import { ApiError, call } from '../../lib/api';
import { addDays, todayIso } from '../../lib/dates';
import { Signal } from '../../lib/signal';

/* Fitness on this page: is Garmin connected, the days with their numbers, the activities, and the
 * curves of the days that were opened. All of it comes from the server (worker/index.ts, "fitness"),
 * which reads Garmin with the key of the person; the page never talks to Garmin. It is kept in
 * memory only: not in the copy on the device, not in what Bento loads at its start. */

export type { Activity, Curves, Parts };

export interface State {
  /** The server said how it is. */
  known: boolean;
  connected: boolean;
  /** The last reading that worked (ms). */
  at: number | null;
  error: string | null;
  /** Garmin does not take the key any more. */
  keyBad: boolean;
  /** The first day Garmin has something for; `back`: read whole from that day on. */
  first: string | null;
  back: string | null;
  more: boolean;
  /** Where each of the five heart rate zones starts, and the highest heart rate. */
  zones: number[] | null;
  inExport: boolean;
}

export const state = new Signal<State>({ known: false, connected: false, at: null, error: null, keyBad: false, first: null, back: null, more: false, zones: null, inExport: false });
/** Garmin is being read now. */
export const reading = new Signal(false);
/** The days of the server are on the page. */
export const loaded = new Signal(false);
/** Counts up when a day, an activity or a curve changed: what shows them is drawn again. */
export const changed = new Signal(0);
const bump = () => changed.set(changed.value + 1);

const days = new Map<string, Parts>();
let activities = new Map<string, Activity[]>();
const curves = new Map<string, Curves>();
/** Curves that went on since they were asked for (the day still runs): they show until the new ones come. */
const stale = new Set<string>();

const NOTHING: Parts = {};
const NONE: Activity[] = [];
export const dayOf = (day: string): Parts => days.get(day) ?? NOTHING;
export const hasDay = (day: string): boolean => days.has(day);
export const activitiesOf = (day: string): Activity[] => activities.get(day) ?? NONE;
export const curvesOf = (day: string): Curves | null => curves.get(day) ?? null;
/** The first day that is on the page. */
export function firstDay(): string | null {
  let first: string | null = null;
  for (const day of days.keys()) if (!first || day < first) first = day;
  return first;
}

type Answer = Omit<State, 'known'>;
const take = (a: Answer): void => state.set({ known: true, connected: a.connected, at: a.at, error: a.error, keyBad: a.keyBad, first: a.first, back: a.back, more: a.more, zones: a.zones, inExport: a.inExport });

/** A year and a little: what the trends can show. */
const SPAN = 370;

/** The days from this one on (none: all of them), as the server has them. */
async function load(from?: string): Promise<void> {
  const today = todayIso();
  const start = from ?? addDays(today, -SPAN);
  const got = await call<{ days: Record<string, Parts>; activities: Activity[] }>(`/api/fitness?from=${start}&to=${addDays(today, 1)}`);
  if (!from) days.clear();
  for (const [day, parts] of Object.entries(got.days)) days.set(day, parts);
  const next = new Map(from ? [...activities].filter(([day]) => day < start) : []);
  for (const a of got.activities) next.set(a.day, [...(next.get(a.day) ?? []), a]);
  for (const list of next.values()) list.sort((a, b) => a.at - b.at);
  activities = next;
  loaded.set(true);
  bump();
}

/** Does the plugin run (it was not turned off)? A reading of many steps stops when not. */
let on = false;
export const live = (is: boolean): void => {
  on = is;
  if (!is) {
    days.clear();
    activities.clear();
    curves.clear();
    loaded.set(false);
  }
};

/** Read Garmin: a step, and again while a part of the past is still to come. `force`: also when
 *  the last reading was a moment ago (Read now). Gives false when it did not work. */
export async function readNow(force = false): Promise<boolean> {
  if (reading.value || !state.value.connected) return true;
  reading.set(true);
  try {
    for (let step = 0; step < 40 && on && state.value.connected; step++) {
      const a = await call<Answer & { read: boolean }>('/api/fitness/read', { method: 'POST', body: JSON.stringify({ today: todayIso(), force: force && step === 0 }) });
      const past = step > 0 || state.value.more;
      take(a);
      if (a.read) {
        stale.add(todayIso()).add(addDays(todayIso(), -1));
        await load(past || !loaded.value ? undefined : addDays(todayIso(), -35));
      }
      if (a.error) return false;
      if (!a.more) break;
    }
    return true;
  } catch (err) {
    // (The server could not be reached: what is here stays, and the next look asks again.)
    if (!(err instanceof ApiError)) throw err;
    return false;
  } finally {
    reading.set(false);
  }
}

/** The page shows, or the window came back: how it is, the days, then Garmin when it is time. */
export async function refresh(): Promise<void> {
  try {
    take(await call<Answer>('/api/fitness/state'));
    if (!loaded.value) await load();
    void readNow();
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    if (!state.value.known) state.set({ ...state.value, known: true, error: err.message });
  }
}
/** For Settings: only how it is. */
export const readState = async (): Promise<void> => take(await call<Answer>('/api/fitness/state'));

const asked = new Set<string>();
/** The curves of a day: asked for when the day is opened, and again after a reading. */
export async function loadCurves(day: string): Promise<void> {
  if ((curves.has(day) && !stale.has(day)) || asked.has(day)) return;
  asked.add(day);
  stale.delete(day);
  try {
    const got = await call<{ curves: Curves; moving: Parts['moving'] | null }>(`/api/fitness/day/${day}`);
    curves.set(day, got.curves);
    if (got.moving && days.has(day)) days.set(day, { ...days.get(day), moving: got.moving });
    bump();
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
  } finally {
    asked.delete(day);
  }
}

const send = (path: string, method: string, body: object = {}) => call<Answer>(path, { method, body: JSON.stringify(body) });

/** Connect Garmin: the server tries the key, keeps it, and starts to read. */
export async function connect(key: string): Promise<void> {
  take(await send('/api/fitness/key', 'PUT', { key }));
  void readNow();
}
export const disconnect = async (): Promise<void> => take(await send('/api/fitness/key', 'DELETE'));
export const setInExport = async (is: boolean): Promise<void> => take(await send('/api/fitness/in-export', 'PUT', { on: is }));
export async function deleteAll(): Promise<void> {
  take(await send('/api/fitness/delete', 'POST'));
  days.clear();
  activities.clear();
  curves.clear();
  bump();
}
