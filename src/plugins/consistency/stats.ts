import { addDays, daysBetween } from '../../lib/dates';
import { marksOf, periodOf, type Cadence, type Data, type Marks, type Routine } from './store';

/* What the page says about the days: how much of a day was done (its ring and its point in the line
 * of Consistency), and the streak. Both the ring and the line count all routines, the weekly and the
 * monthly ones with a small weight; the streak counts only the daily ones. */

interface Daily {
  first: string;
  until: string | null;
  marks: Marks;
}

/** The day a routine counts from: the day it was made, or one before it that was marked since. */
export function firstDay(first: string, marks: Marks): string {
  let from = first;
  for (const day of marks.keys()) if (day < from) from = day;
  return from;
}

const dailies = (d: Data): Daily[] =>
  d.routines
    .filter((r) => r.cadence === 'day')
    .map((r) => ({ first: r.first, until: r.until, marks: marksOf(d, r.id) }));

/** How many daily routines a day had and how many were done. Null: the day had nothing to do (no
 *  daily routine yet, or a rest day for all of them): it counts neither way. A day before a routine
 *  was made counts for it only where it was marked later. A day before all of them that was marked
 *  later counts for the ones that were made on the first day (`begin`), so its ring is what its
 *  cards show. */
function dailyOf(list: Daily[], day: string, begin: string): { all: number; done: number } | null {
  const early = day < begin && list.some((r) => r.marks.get(day) === 1);
  let all = 0;
  let done = 0;
  for (const r of list) {
    if (r.until && day >= r.until) continue;
    if (day < r.first && !r.marks.has(day) && !(early && r.first === begin)) continue;
    const mark = r.marks.get(day);
    if (mark === 2) continue;
    all++;
    if (mark === 1) done++;
  }
  return all ? { all, done } : null;
}

/** What a weekly or a monthly routine is for one day: how much it counts next to a daily one, and
 *  how much of that is done. Null: it was not there that day. */
type Spread = (day: string) => { weight: number; paid: number; ticked: boolean } | null;

/** A weekly or a monthly routine, spread over the days of its week or month (twice
 *  a month is 2/30 of a daily routine on each day). Each tick is worth as much as a tick of a daily
 *  one: three times a week, it pays for 7/3 days. It pays for its own day first, then for the days
 *  of the week from the first one on, so in a week that is full every day is paid. */
/** The first day of the week or the month after the one that starts on `from`. (The 28th and four
 *  days are always in the next month.) */
const nextOf = (cadence: Cadence, from: string): string => (cadence === 'week' ? addDays(from, 7) : `${addDays(`${from.slice(0, 8)}28`, 4).slice(0, 8)}01`);

function spread(r: Routine, marks: Marks): Spread {
  const periods = new Map<string, { weight: number; paid: Map<string, number> }>();
  const period = (from: string) => {
    const next = nextOf(r.cadence, from);
    const length = daysBetween(from, next);
    const all = Array.from({ length }, (_, i) => addDays(from, i));
    const ticks = all.filter((day) => marks.get(day) === 1).length;
    const there = all.filter((day) => (day >= r.first || marks.get(day) === 1) && !(r.until && day >= r.until));
    const paid = new Map<string, number>();
    let left = ticks >= r.times ? Infinity : (ticks * length) / r.times;
    for (const own of [true, false]) {
      for (const day of there) {
        if ((marks.get(day) === 1) !== own) continue;
        const part = Math.min(1, left);
        paid.set(day, part);
        left -= part;
      }
    }
    return { weight: Math.min(1, r.times / length), paid };
  };
  return (day) => {
    const from = periodOf(r.cadence, day);
    let p = periods.get(from);
    if (!p) periods.set(from, (p = period(from)));
    const paid = p.paid.get(day);
    return paid === undefined ? null : { weight: p.weight, paid: p.weight * paid, ticked: marks.get(day) === 1 };
  };
}

/** How much of a day was done, 0 to 1: the daily routines, and next to them the weekly and monthly
 *  ones with their small weight. All of it is done when every daily one is, and at least the day's
 *  part of the others: they are paid for, or as much was ticked on the day itself (one is enough,
 *  as long as all of them together are no more than one a day). */
function shareOf(daily: { all: number; done: number }, others: Spread[], day: string): number {
  let weight = 0;
  let paid = 0;
  let ticked = 0;
  for (const other of others) {
    const o = other(day);
    if (!o) continue;
    weight += o.weight;
    paid += o.paid;
    if (o.ticked) ticked++;
  }
  return (daily.done + Math.min(weight, Math.max(paid, ticked))) / (daily.all + weight);
}

export interface Day {
  /** How much of it was done (`shareOf`). Null: it had nothing to do, it has not come, or it is
   *  today and nothing was ticked yet. */
  share: number | null;
  /** It counts for the streak. */
  ok: boolean;
}

export interface Summary {
  /** The days of a week from this Monday on. */
  week: Day[];
  /** Days in a row that counted. A day with nothing to do is passed over; today breaks nothing
   *  while it is not over. */
  streak: number;
  /** Weeks and months in a row in which every weekly or monthly routine got its times (`runOf`). */
  weeks: number;
  months: number;
  /** The line: the share of each day from `start` to today. Empty: no daily routine yet. */
  line: (number | null)[];
  start: string;
  /** The rolling means of the line, day by day as it is (`rolling`). */
  means: { week: (number | null)[]; month: (number | null)[] };
}

/** Weeks or months in a row in which every weekly (monthly) routine got its times.
 *  A routine counts for a
 *  period that it was there for: made (or first marked) by its first day, or done in it, and not
 *  deleted before its end, so a new or a deleted routine never breaks a run. A period without one is
 *  passed over. The period that runs counts once it is done and breaks nothing before it is over.
 *  0 while there is no routine of that kind. */
function runOf(d: Data, cadence: 'week' | 'month', today: string): number {
  const list = d.routines
    .filter((r) => r.cadence === cadence)
    .map((r) => {
      const marks = marksOf(d, r.id);
      return { r, marks, from: firstDay(r.first, marks) };
    });
  if (!list.some(({ r }) => !r.until || r.until > today)) return 0;
  const oldest = periodOf(cadence, list.reduce((m, x) => (x.from < m ? x.from : m), today));
  let run = 0;
  for (let start = periodOf(cadence, today), now = true; start >= oldest; start = periodOf(cadence, addDays(start, -1)), now = false) {
    const next = nextOf(cadence, start);
    let due = 0;
    let missed = false;
    for (const { r, marks, from } of list) {
      if (r.until && r.until < next) continue;
      let ticks = 0;
      for (const [day, mark] of marks) if (mark === 1 && day >= start && day < next) ticks++;
      const done = ticks >= r.times;
      if (from > start && !done) continue;
      due++;
      if (!done) missed = true;
    }
    if (!due) continue;
    if (!missed) run++;
    else if (!now) break;
  }
  return run;
}

/** How many days the rolling means of the line take: a week and a month. */
export const MEAN_DAYS = { week: 7, month: 30 } as const;

/** The rolling mean of the line: for each day the shares of the
 *  last `length` days, that one too, added up and divided by how many of them had one (a day with
 *  nothing to do is passed over, as in the line). A day has one once a whole week or month of the
 *  line has gone by; today has none, since it is not over. */
function rolling(line: (number | null)[], length: number): (number | null)[] {
  return line.map((_, i) => {
    if (i < length - 1 || i === line.length - 1) return null;
    let sum = 0;
    let n = 0;
    for (let j = i - length + 1; j <= i; j++) {
      const v = line[j];
      if (v === null) continue;
      sum += v;
      n++;
    }
    return n ? sum / n : null;
  });
}

export function summary(d: Data, today: string, monday: string): Summary {
  const list = dailies(d);
  const others = d.routines.filter((r) => r.cadence !== 'day').map((r) => spread(r, marksOf(d, r.id)));
  const begin = list.reduce((m, r) => (r.first < m ? r.first : m), today);
  // (Not by one that was ticked today and then deleted.)
  const started = d.routines.some((r) => !(r.until && today >= r.until) && marksOf(d, r.id).get(today) === 1);
  const dayOf = (day: string): Day => {
    const daily = day > today ? null : dailyOf(list, day, begin);
    if (!daily) return { share: null, ok: false };
    // (A share of 75% is reached by 6 of 8: the sum is not exact.)
    const ok = (daily.done / daily.all) * 100 >= d.target - 1e-6;
    return { share: day === today && !started ? null : shareOf(daily, others, day), ok };
  };
  const week = Array.from({ length: 7 }, (_, i) => dayOf(addDays(monday, i)));
  let start = list.reduce((m, r) => firstDay(m, r.marks), begin);
  const line: (number | null)[] = [];
  let streak = 0;
  const weeks = runOf(d, 'week', today);
  const months = runOf(d, 'month', today);
  if (!list.length) return { week, streak, weeks, months, line, start, means: { week: [], month: [] } };
  for (let i = 0, from = start, n = daysBetween(start, today); i <= n; i++) {
    const day = i === n ? today : addDays(from, i);
    const { share, ok } = dayOf(day);
    // A day before the first routine was made that was filled in later never counts against the
    // person (one old tick, and nothing else that day).
    const value = day < begin && !ok ? null : share;
    if (!line.length) {
      if (value === null && day !== today) continue;
      start = day;
    }
    line.push(value);
    if (ok) streak++;
    else if (value !== null && day !== today) streak = 0;
  }
  return { week, streak, weeks, months, line, start, means: { week: rolling(line, MEAN_DAYS.week), month: rolling(line, MEAN_DAYS.month) } };
}
