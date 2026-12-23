// A change or a delete of one repeat of an own event that repeats (1.38): Bento
// asks whether it is for this event only, for this and the following ones, or for all of them
// (also the past ones). The dialog is RepeatDialog (RepeatDialog.tsx), on every page.
//
//   This event       the day is left out of the series (`skip`); the change is an event of its own
//   This and later   the series ends the day before; a new series with the change starts that day
//   All events       the series itself changes (as before 1.38)

import { newId, type CalEvent } from '../../lib/api';
import { addDays, daysBetween } from '../../lib/dates';
import { Signal } from '../../lib/signal';

export type RepeatChoice = 'one' | 'later' | 'all';

export interface RepeatAsk {
  kind: 'change' | 'delete';
  ev: CalEvent;
  /** The day of the repeat it is for. */
  day: string;
  /** "This event" can be picked (not when the change is one of the repeats themselves). */
  one: boolean;
  resolve: (choice: RepeatChoice | null) => void;
}

/** The question that shows now, or null. */
export const repeatAsk = new Signal<RepeatAsk | null>(null);

function ask(kind: RepeatAsk['kind'], ev: CalEvent, day: string, one: boolean): Promise<RepeatChoice | null> {
  repeatAsk.value?.resolve(null);
  return new Promise((resolve) => repeatAsk.set({ kind, ev, day, one, resolve }));
}

/** An own event that repeats: the question is asked for it. */
const repeats = (ev: CalEvent) => !ev.source && ev.repeat !== 'none';

/** The event on another day, an all-day event over several days with its last day. */
function onDay(ev: CalEvent, day: string): CalEvent {
  return { ...ev, day, endDay: ev.endDay ? addDays(day, daysBetween(ev.day, ev.endDay)) : ev.endDay };
}

const months = (iso: string) => +iso.slice(0, 4) * 12 + +iso.slice(5, 7) - 1;
const two = (n: number) => String(n).padStart(2, '0');
/** A day that is in the calendar ("2027-02-31" is not: that month has no repeat, and the server
 *  refuses the whole event for it). */
const real = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso);
};

/** The days left out of a series (`skip`) when its repeat on `from` is on `to` now (the series, or
 *  its part from there on, moved to another day): each goes with its repeat, so a repeat that was
 *  deleted or changed on its own stays away (until 1.102 a weekly series moved by a day brought
 *  it back on the day after). A daily or weekday series keeps the days: its repeats do not move. */
function moveSkip(skip: string[] | undefined, repeat: CalEvent['repeat'], from: string, to: string): string[] | undefined {
  if (!skip?.length || from === to) return skip;
  switch (repeat) {
    case 'weekly':
      return skip.map((d) => addDays(d, daysBetween(from, to)));
    case 'monthly': {
      const by = months(to) - months(from);
      return skip
        .map((d) => {
          const m = months(d) + by;
          return `${Math.floor(m / 12)}-${two((m % 12) + 1)}-${to.slice(8)}`;
        })
        .filter(real);
    }
    case 'yearly':
      return skip.map((d) => `${+d.slice(0, 4) + +to.slice(0, 4) - +from.slice(0, 4)}-${to.slice(5)}`).filter(real);
    default:
      return skip;
  }
}

/** What to keep for a change of the repeat on `day` of `was`. `next`: the series with the change,
 *  as it would be for all its repeats (moved to another day: its day and its end of repeats moved
 *  as much; its left-out days as kept). Gives the events to save, and the one that is the changed
 *  repeat now. */
export function splitChange(was: CalEvent, day: string, next: CalEvent, choice: RepeatChoice): { save: CalEvent[]; changed: CalEvent } {
  const shift = daysBetween(was.day, next.day);
  // The left-out days go with their repeats only while the rule stays: another rule has other repeats.
  const keepRule = next.repeat === was.repeat;
  if (choice === 'all' || (choice === 'later' && day <= was.day)) {
    const all: CalEvent = keepRule ? { ...next, skip: moveSkip(next.skip, next.repeat, was.day, next.day) } : next;
    return { save: [all], changed: all };
  }
  if (choice === 'one') {
    const one: CalEvent = { ...onDay(next, addDays(day, shift)), id: newId(), repeat: 'none', until: null, skip: undefined, origin: was.origin ?? null };
    return { save: [{ ...was, skip: [...new Set([...(was.skip ?? []), day])].sort() }, one], changed: one };
  }
  const later = (was.skip ?? []).filter((d) => d >= day);
  const rest: CalEvent = {
    ...onDay(next, addDays(day, shift)),
    id: newId(),
    skip: keepRule ? moveSkip(later, next.repeat, day, addDays(day, shift)) : later,
    origin: was.origin ?? null,
  };
  // Repeats until a day before this one: no repeat is left from here on, so the series only ends
  // on that day (1.81: until then a new part that ended before it began was refused by the server,
  // and its save never went through).
  if (rest.until && rest.until < rest.day) {
    const end = addDays(rest.until, -shift);
    const ended: CalEvent = { ...was, until: end < was.day ? was.day : end, skip: (was.skip ?? []).filter((d) => d <= end) };
    return { save: [ended], changed: ended };
  }
  return { save: [{ ...was, until: addDays(day, -1), skip: (was.skip ?? []).filter((d) => d < day) }, rest], changed: rest };
}

/** Keep a change of an own event (`was` as it is kept, `next` with the change) whose repeat on
 *  `day` was changed: an event that repeats asks first. Gives the event that is the changed one
 *  now, or null when the question was let be (nothing was kept). */
export async function keepChange(save: (ev: CalEvent) => void, was: CalEvent, day: string, next: CalEvent): Promise<CalEvent | null> {
  if (!repeats(was)) {
    save(next);
    return next;
  }
  const shift = daysBetween(was.day, next.day);
  // A change of the repeats themselves is for the series: not for one event.
  const ofRepeats = next.repeat !== was.repeat || (next.until ?? null) !== (was.until ? addDays(was.until, shift) : null);
  const choice = await ask('change', was, day, !ofRepeats);
  if (!choice) return null;
  const { save: list, changed } = splitChange(was, day, next, choice);
  list.forEach(save);
  return changed;
}

/** Delete an own event, or the repeat of it on `day`: an event that repeats asks first. Gives
 *  false when the question was let be. */
export async function deleteRepeat(save: (ev: CalEvent) => void, remove: (id: string) => void, was: CalEvent, day: string): Promise<boolean> {
  if (!repeats(was)) {
    remove(was.id);
    return true;
  }
  const choice = await ask('delete', was, day, true);
  if (!choice) return false;
  if (choice === 'all' || (choice === 'later' && day <= was.day)) remove(was.id);
  else if (choice === 'one') save({ ...was, skip: [...new Set([...(was.skip ?? []), day])].sort() });
  else save({ ...was, until: addDays(day, -1), skip: (was.skip ?? []).filter((d) => d < day) });
  return true;
}
