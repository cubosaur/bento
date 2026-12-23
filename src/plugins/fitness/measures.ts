import { addDays, DAY_SHORT, fromIso, monthName, weekdayOf } from '../../lib/dates';
import type { Group } from './prefs';
import { activitiesOf, dayOf, type Activity } from './store';

/* The measures of Fitness: for each one its name, icon and colour, how its number is taken from a
 * day, how it is written, and how it is drawn over weeks (Trends.tsx). One that has no data (the
 * watch does not measure it, or nothing is logged) shows nowhere. */

export const hm = (min: number): string => {
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
export const many = (n: number): string => Math.round(n).toLocaleString('en-GB');
export const one = (n: number): string => String(Math.round(n * 10) / 10);
export const km = (m: number): string => (m >= 99_950 ? String(Math.round(m / 1000)) : (m / 1000).toFixed(1));
export const shortDay = (day: string): string => `${DAY_SHORT[weekdayOf(day)]} ${fromIso(day).getDate()} ${monthName(day).slice(0, 3)}`;
export const dayMonth = (day: string): string => `${fromIso(day).getDate()} ${monthName(day).slice(0, 3)}`;
/** "GOOD" or "EASY_AEROBIC" as words. */
export const words = (key: string): string => {
  const s = key.toLowerCase().replaceAll('_', ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** A run, also on a treadmill or a trail. */
export const isRun = (a: Activity): boolean => /running|_run$|^run$/.test(a.kind);
export const iconOf = (a: Activity): string =>
  isRun(a) || /walking|hiking/.test(a.kind) ? 'shoe' : /cycling|bik/.test(a.kind) ? 'bike' : /strength/.test(a.kind) ? 'dumbbell' : /swim/.test(a.kind) ? 'water' : /stair/.test(a.kind) ? 'stairs' : 'bolt';

const total = (list: Activity[], of: (a: Activity) => number | undefined): number => list.reduce((s, a) => s + (of(a) ?? 0), 0);

export interface Measure {
  id: string;
  name: string;
  icon: string;
  /** A variable of app.css: a colour for each kind of thing. */
  color: string;
  group: Group;
  /** Columns from zero, a line, or a bar from the lowest to the highest of the day. */
  draw: 'col' | 'line' | 'range';
  /** The number of a day (undefined: none). */
  of: (day: string) => number | undefined;
  low?: (day: string) => number | undefined;
  /** What is usual as Garmin says it (else it is taken from the last four weeks). */
  band?: (day: string) => [number, number] | undefined;
  /** Adds up over the day: the number of today is not whole yet, and no part of an average. */
  adds?: boolean;
  /** Adds up over a week: always a column for each week. */
  weekly?: boolean;
  /** A number with its unit; `tick`: short, for the axis. */
  say: (v: number, low?: number) => string;
  tick?: (v: number) => string;
  /** A line shows at least this much from its lowest to its highest: a breath more or less is no mountain. */
  span?: number;
  /** Steps of the axis (hours of sleep are counted in 60, not in 50). */
  step?: number[];
}

const HOURS = [60, 120, 180, 240, 300, 480];
const hours = (v: number) => `${Math.round(v / 60)} h`;
const short = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v)));

export const MEASURES: Measure[] = [
  { id: 'sleep', name: 'Sleep', icon: 'moon', color: 'var(--fit-sleep)', group: 'sleep', draw: 'col', of: (d) => dayOf(d).sleep?.total, say: hm, tick: hours, step: HOURS },
  { id: 'score', name: 'Sleep score', icon: 'moon', color: 'var(--fit-sleep)', group: 'sleep', draw: 'line', span: 20, of: (d) => dayOf(d).sleep?.score, say: (v) => String(Math.round(v)) },
  {
    id: 'hrv',
    name: 'HRV',
    icon: 'pulse',
    color: 'var(--fit-hrv)',
    group: 'heart',
    draw: 'line',
    span: 16,
    of: (d) => dayOf(d).hrv?.avg,
    band: (d) => {
      const h = dayOf(d).hrv;
      return h?.low && h.up ? [h.low, h.up] : undefined;
    },
    say: (v) => `${Math.round(v)} ms`,
    tick: one,
  },
  { id: 'rhr', name: 'Resting heart rate', icon: 'heart', color: 'var(--fit-heart)', group: 'heart', draw: 'line', span: 8, of: (d) => dayOf(d).sum?.rhr, say: (v) => `${Math.round(v)} bpm`, tick: one },
  { id: 'battery', name: 'Body Battery', icon: 'battery', color: 'var(--fit-energy)', group: 'energy', draw: 'range', of: (d) => dayOf(d).sum?.bbHigh, low: (d) => dayOf(d).sum?.bbLow, say: (v, l) => (l === undefined ? one(v) : `${Math.round(l)} – ${Math.round(v)}`), tick: one },
  { id: 'stress', name: 'Stress', icon: 'wave', color: 'var(--fit-stress)', group: 'energy', draw: 'line', span: 15, of: (d) => dayOf(d).sum?.stress, say: (v) => String(Math.round(v)) },
  { id: 'breath', name: 'Breathing', icon: 'wind', color: 'var(--fit-energy)', group: 'energy', draw: 'line', span: 5, of: (d) => dayOf(d).sum?.breath, say: (v) => `${one(v)} a minute`, tick: one },
  { id: 'oxygen', name: 'Blood oxygen', icon: 'water', color: 'var(--fit-energy)', group: 'energy', draw: 'line', span: 6, of: (d) => dayOf(d).sum?.oxygen, say: (v) => `${one(v)} %`, tick: one },
  { id: 'steps', name: 'Steps', icon: 'stairs', color: 'var(--fit-move)', group: 'moves', draw: 'col', adds: true, of: (d) => dayOf(d).sum?.steps, say: many, tick: short },
  { id: 'minutes', name: 'Intensity minutes', icon: 'bolt', color: 'var(--fit-move)', group: 'moves', draw: 'col', adds: true, weekly: true, of: (d) => intensity(d), say: (v) => `${Math.round(v)} min`, tick: short },
  { id: 'time', name: 'Activity time', icon: 'clock', color: 'var(--fit-move)', group: 'moves', draw: 'col', adds: true, weekly: true, of: (d) => total(activitiesOf(d), (a) => a.len), say: hm, tick: hours, step: HOURS },
  { id: 'load', name: 'Training load', icon: 'dumbbell', color: 'var(--fit-move)', group: 'moves', draw: 'col', adds: true, weekly: true, of: (d) => total(activitiesOf(d), (a) => a.load), say: many, tick: short },
  { id: 'run', name: 'Running', icon: 'shoe', color: 'var(--fit-move)', group: 'moves', draw: 'col', adds: true, weekly: true, of: (d) => total(activitiesOf(d).filter(isRun), (a) => a.far) / 1000, say: (v) => `${one(v)} km`, tick: one },
  { id: 'active', name: 'Active calories', icon: 'flame', color: 'var(--fit-move)', group: 'moves', draw: 'col', adds: true, of: (d) => dayOf(d).sum?.active, say: (v) => `${many(v)} kcal`, tick: short },
  { id: 'floors', name: 'Floors', icon: 'stairs', color: 'var(--fit-move)', group: 'moves', draw: 'col', adds: true, of: (d) => dayOf(d).sum?.floors, say: (v) => String(Math.round(v)) },
  { id: 'vo2', name: 'VO2 max', icon: 'wind', color: 'var(--fit-hrv)', group: 'body', draw: 'line', span: 3, of: (d) => dayOf(d).vo2?.run ?? dayOf(d).vo2?.bike, say: one },
  { id: 'age', name: 'Fitness age', icon: 'watch', color: 'var(--fit-hrv)', group: 'body', draw: 'line', span: 3, of: (d) => dayOf(d).age?.age, say: one },
  { id: 'weight', name: 'Weight', icon: 'scale', color: 'var(--fit-hrv)', group: 'body', draw: 'line', span: 3, of: (d) => dayOf(d).weight?.kg, say: (v) => `${one(v)} kg`, tick: one },
  { id: 'water', name: 'Water', icon: 'water', color: 'var(--fit-energy)', group: 'body', draw: 'col', adds: true, of: (d) => dayOf(d).sum?.water, say: (v) => `${many(v)} ml`, tick: short },
  { id: 'food', name: 'Food', icon: 'flame', color: 'var(--fit-stress)', group: 'body', draw: 'col', adds: true, of: (d) => dayOf(d).food?.kcal, say: (v) => `${many(v)} kcal`, tick: short },
];
export const measure = (id: string): Measure => MEASURES.find((m) => m.id === id)!;

/** Garmin counts a vigorous minute twice. */
export function intensity(day: string): number | undefined {
  const s = dayOf(day).sum;
  return s && (s.moderate !== undefined || s.vigorous !== undefined) ? (s.moderate ?? 0) + 2 * (s.vigorous ?? 0) : undefined;
}

export interface Point {
  day: string;
  v: number;
}
/** The numbers of a measure over days, the ones that are there. */
export function points(m: Measure, from: string, to: string): Point[] {
  const out: Point[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const v = m.of(day);
    if (v !== undefined) out.push({ day, v });
  }
  return out;
}
/** The last number up to a day (a weight, VO2 max: not there every day). */
export function latest(m: Measure, day: string, back = 365): Point | null {
  for (let i = 0; i <= back; i++) {
    const at = addDays(day, -i);
    const v = m.of(at);
    if (v !== undefined) return { day: at, v };
  }
  return null;
}
export const mean = (list: number[]): number => list.reduce((a, b) => a + b, 0) / list.length;

/** What is usual: Garmin's own range, else where most days of the four weeks before lie. */
export function usual(m: Measure, day: string): [number, number] | undefined {
  const own = m.band?.(day);
  if (own) return own;
  const v = points(m, addDays(day, -28), addDays(day, -1))
    .map((p) => p.v)
    .sort((a, b) => a - b);
  // (Of a few days nothing is usual.)
  return v.length < 10 ? undefined : [v[Math.floor(v.length * 0.15)], v[Math.ceil(v.length * 0.85) - 1]];
}

/** The lowest and the highest of a line, at least `span` apart. */
export function bounds(m: Measure, list: number[]): [number, number] {
  const lo = Math.min(...list);
  const hi = Math.max(...list);
  const more = Math.max(0, (m.span ?? 1) - (hi - lo)) / 2;
  return [lo - more, hi + more];
}
