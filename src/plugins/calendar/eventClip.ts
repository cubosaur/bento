import { newId, type CalEvent, type Repeat } from '../../lib/api';
import { addDays, daysBetween, fmtTime, longDate } from '../../lib/dates';
import { Signal } from '../../lib/signal';

/** An event that was copied (1.28: its menu, or Ctrl+C on the event that is open). Ctrl+V or
 *  Paste in the menu of a free place adds a copy of it there, as an own event: in the calendar,
 *  and since 1.77 next to a day of Notes too. `text` is what was put on the clipboard of the
 *  system with it: when something else was copied since, Ctrl+V is for that (null: it could not
 *  be put there). */
export const copied = new Signal<{ ev: CalEvent; day: string; text: string | null } | null>(null);

const copyText = (ev: CalEvent, day: string) => `${ev.title} · ${longDate(day)}${ev.start === null ? '' : `, ${fmtTime(ev.start)}–${fmtTime(ev.end ?? ev.start + 60)}`}`;

/** Copy an event; `day`: the day of the one that was copied (an event that repeats starts earlier). */
export function copyEvent(ev: CalEvent, day: string): void {
  const text = copyText(ev, day);
  const mine = { ev, day, text: null };
  copied.set(mine);
  navigator.clipboard?.writeText(text).then(
    () => copied.value === mine && copied.set({ ev, day, text }),
    () => {},
  );
}

/** How an event repeats, in words for a question. */
export const REPEAT_WORDS: Record<Repeat, string> = { none: '', daily: 'every day', weekdays: 'from Monday to Friday', weekly: 'every week', monthly: 'every month', yearly: 'every year' };

/** The copied event repeats: a paste asks first, all its repeats or just this one. */
export const copiedRepeats = (): boolean => !!copied.value && copied.value.ev.repeat !== 'none';

/** A copy of the copied event on a day: at a time (null: at the time it had), as long as it was,
 *  with all it has (tag, participation, place, where it came from). `series`: with its repeats,
 *  from that day on (and as long after it as before); else one time. An own event, to be saved. */
export function pastedEvent(day: string, at: number | null, series = false): CalEvent | null {
  const got = copied.value;
  if (!got) return null;
  const c = got.ev;
  const start = c.start === null ? null : Math.min(1440 - 15, at ?? c.start);
  const length = c.start === null ? 0 : Math.max(15, (c.end ?? c.start + 60) - c.start);
  const span = c.start === null && c.endDay ? daysBetween(c.day, c.endDay) : 0;
  const repeats = series && c.repeat !== 'none';
  return {
    id: newId(),
    day,
    start,
    end: start === null ? null : Math.min(1440, start + length),
    title: c.title.trim() || 'Event',
    location: c.location,
    tagId: c.tagId,
    repeat: repeats ? c.repeat : 'none',
    until: repeats && c.until ? addDays(c.until, Math.max(0, daysBetween(got.day, day))) : null,
    role: c.role ?? null,
    endDay: span > 0 ? addDays(day, span) : null,
    origin: c.source ? null : (c.origin ?? null),
  };
}

/** A new event asked for from another page (1.77: New event in the menu next to a day of Notes):
 *  the calendar opens with it in its panel, at that day and minute. */
export const newEventAsk = new Signal<{ day: string; min: number } | null>(null);
