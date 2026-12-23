/** Local calendar dates as YYYY-MM-DD. A week is keyed by the date of its Monday. */

export function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fromIso(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso: string, days: number): string {
  const d = fromIso(iso);
  d.setDate(d.getDate() + days);
  return toIso(d);
}

export function mondayOf(iso: string): string {
  const d = fromIso(iso);
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return toIso(d);
}

export const todayIso = () => toIso(new Date());

/** ISO 8601 week number, shown as a label only. */
export function weekNumber(iso: string): number {
  const d = fromIso(iso);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const firstThursday = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function weekLabel(monday: string): string {
  const a = fromIso(monday);
  const b = fromIso(addDays(monday, 6));
  if (a.getMonth() === b.getMonth()) return `${a.getDate()}–${b.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
  if (a.getFullYear() === b.getFullYear()) return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${a.getFullYear()}`;
  return `${a.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
}

export const monthName = (iso: string) => MONTHS[fromIso(iso).getMonth()];

export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** 0 for Monday to 6 for Sunday. */
export const weekdayOf = (iso: string) => (fromIso(iso).getDay() + 6) % 7;

/** "Wed 18 November 2026" */
export function longDate(iso: string): string {
  const d = fromIso(iso);
  return `${DAY_SHORT[weekdayOf(iso)]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "November 2026" */
export function monthYear(iso: string): string {
  const d = fromIso(iso);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** Minutes from midnight as "09:00", "15:30": always the clock of 24 hours, never am and pm. */
export function fmtTime(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Minutes from midnight as "09:00" (for a time field), and back. `allow24`: the end of an event,
 *  where midnight is the end of the day ("24:00", 1440), also when "00:00" or "0" was typed. */
export const toClock = (min: number, allow24 = false) =>
  allow24 && min >= 1440 ? '24:00' : `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export function fromClock(value: string, allow24 = false): number | null {
  // "9:30", "09.30", "0930", "930", "9": what a person types for a time of 24 hours.
  const m = value.trim().match(/^(\d{1,2})[:.]?(\d{2})?$/) ?? value.trim().match(/^(\d{2})(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2] ?? 0);
  if (h > 24 || mm > 59 || (h === 24 && mm > 0)) return null;
  return allow24 ? h * 60 + mm || 1440 : Math.min(1439, h * 60 + mm);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((fromIso(b).getTime() - fromIso(a).getTime()) / 86400000);
}

/** "20/11/2026": a date in a field. */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** What a person types for a date: "20/11/2026", "20.11.26", "20/11" (the year of `near`),
 *  "20" (its month too), "2026-11-20". Null when it is not a day of the calendar. */
export function parseDate(text: string, near: string): string | null {
  const t = text.trim();
  const base = fromIso(near);
  let y = base.getFullYear();
  let m = base.getMonth() + 1;
  let d: number;
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const typed = t.match(/^(\d{1,2})(?:[/. -](\d{1,2})(?:[/. -](\d{2}|\d{4}))?)?$/);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (typed) {
    d = Number(typed[1]);
    if (typed[2]) m = Number(typed[2]);
    if (typed[3]) y = typed[3].length === 2 ? 2000 + Number(typed[3]) : Number(typed[3]);
  } else return null;
  const out = new Date(y, m - 1, d);
  return out.getFullYear() === y && out.getMonth() === m - 1 && out.getDate() === d && y >= 2000 && y < 2200 ? toIso(out) : null;
}
