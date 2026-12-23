/* On which days a repeating task is. The server makes the tasks of a week that is opened; a page
 * without a connection works out the same ones itself. */

/** A rule of a series: the day it counts from, how often, until when. */
export interface SeriesRule {
  anchor: string;
  unit: string;
  every: number;
  /** 0 (Monday) to 6, as "0,2,4". */
  weekdays: string;
  until: string | null;
}

/** A rule the series had before its rule was changed on a later task: it makes the tasks of the
 *  days after the rule before it, up to and with `upto`. */
export interface PastRule extends SeriesRule {
  upto: string;
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86400000);
/** 0 for Monday to 6 for Sunday. */
const weekdayOf = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Does a rule make a task on this day? */
export function ruleOn(s: SeriesRule, day: string): boolean {
  if (s.until && day > s.until) return false;
  const every = Math.max(1, s.every);
  if (s.unit === 'day') return mod(dayNumber(day) - dayNumber(s.anchor), every) === 0;
  if (s.unit === 'week') {
    if (!s.weekdays.split(',').includes(String(weekdayOf(day)))) return false;
    const weeks = Math.round((dayNumber(day) - weekdayOf(day) - (dayNumber(s.anchor) - weekdayOf(s.anchor))) / 7);
    return mod(weeks, every) === 0;
  }
  const [y, m, d] = day.split('-').map(Number);
  const [ay, am, ad] = s.anchor.split('-').map(Number);
  if (mod((y - ay) * 12 + (m - am), every) !== 0) return false;
  // The 31st in a month of 30 days: its last day.
  return d === Math.min(ad, new Date(Date.UTC(y, m, 0)).getUTCDate());
}

/** Does the series have a task on this day? Each day follows the rule the series had then: a rule
 *  changed on a later task counts from that task on. */
export function repeatsOn(s: SeriesRule & { firstDay: string; past: PastRule[] }, day: string): boolean {
  if (day <= s.firstDay) return false;
  let from = s.firstDay;
  for (const p of s.past) {
    if (day <= p.upto) return day > from && ruleOn(p, day);
    if (p.upto > from) from = p.upto;
  }
  // The rule of now: after the task it was set on (that task is there already).
  return day > s.anchor && ruleOn(s, day);
}

/** The most rules before that a series keeps. */
const MAX_PAST = 200;

/** A rule set on the task of this day, for a series that has the rule `old` (null: a new one, or
 *  one that was stopped): the days before keep the rules they had. Gives where the series begins
 *  now, and its rules before. */
export function pastWith(old: (SeriesRule & { firstDay: string; past: PastRule[] }) | null, day: string): { firstDay: string; past: PastRule[] } {
  if (!old || day <= old.firstDay) return { firstDay: day, past: [] };
  const past: PastRule[] = [];
  const last = new Date(Date.parse(`${day}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  let from = old.firstDay;
  for (const p of old.past) {
    const upto = p.upto < last ? p.upto : last;
    if (upto > from) {
      past.push({ ...p, upto });
      from = upto;
    }
  }
  if (last > from) past.push({ upto: last, anchor: old.anchor, unit: old.unit, every: old.every, weekdays: old.weekdays, until: old.until });
  // The oldest go: nothing is made on their days any more (their tasks stay).
  return past.length > MAX_PAST ? { firstDay: past[past.length - MAX_PAST - 1].upto, past: past.slice(-MAX_PAST) } : { firstDay: old.firstDay, past };
}
