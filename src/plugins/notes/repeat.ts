import type { Rule, Series } from '../../lib/api';
import { DAY_SHORT, fromIso, longDate, weekdayOf } from '../../lib/dates';

/** How a task repeats. The Worker decides the days (worker/index.ts, repeatsOn); this file has
 *  the choices of the repeat menu and the words for a rule. */

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

export interface Preset {
  label: string;
  /** The detail at the end of the row: which days. */
  key: string;
  rule: Rule;
}

/** The ready choices for a task on this day. */
export function presetsFor(day: string): Preset[] {
  const wd = weekdayOf(day);
  return [
    { label: 'Every day', key: '', rule: { unit: 'day', every: 1, weekdays: [], until: null } },
    { label: 'Every weekday', key: 'Mon to Fri', rule: { unit: 'week', every: 1, weekdays: [0, 1, 2, 3, 4], until: null } },
    { label: 'Every week', key: DAY_SHORT[wd], rule: { unit: 'week', every: 1, weekdays: [wd], until: null } },
    { label: 'Every 2 weeks', key: DAY_SHORT[wd], rule: { unit: 'week', every: 2, weekdays: [wd], until: null } },
    { label: 'Every month', key: `on the ${ordinal(fromIso(day).getDate())}`, rule: { unit: 'month', every: 1, weekdays: [], until: null } },
  ];
}

export const sameRule = (a: Rule, b: Rule) => a.unit === b.unit && a.every === b.every && a.until === b.until && a.weekdays.join() === b.weekdays.join();

/** "every day", "every 2 weeks on Mon, Thu until Wed 24 December 2026" */
export function describe(s: Series): string {
  const n = s.every;
  let out: string;
  if (s.unit === 'day') out = n === 1 ? 'every day' : `every ${n} days`;
  else if (s.unit === 'week') {
    const days = s.weekdays.join() === '0,1,2,3,4' ? 'Mon to Fri' : s.weekdays.map((d) => DAY_SHORT[d]).join(', ');
    out = n === 1 && s.weekdays.length === 7 ? 'every day' : `${n === 1 ? 'every week' : `every ${n} weeks`} on ${days}`;
  } else out = `${n === 1 ? 'every month' : `every ${n} months`} on the ${ordinal(fromIso(s.anchor).getDate())}`;
  return s.until ? `${out} until ${longDate(s.until)}` : out;
}
