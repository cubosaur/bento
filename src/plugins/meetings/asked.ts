import type { MeetingRef } from '../../lib/meetings';
import { noteIsFor } from '../../lib/meetings';
import { notesSeen, peekNotes } from '../../lib/notes';
import { Signal } from '../../lib/signal';

/* What the page of the meeting notes and the plugin around it share: how the notes are grouped,
 * and the meeting whose notes were asked for from another page. */

/** The id of this plugin. */
export const ID = 'meetings';

/** How the notes stand on the page:
 *  a line for each month, the week with a row for each day, a
 *  line for each tag, or the notes of the same meeting together. */
export type Group = 'month' | 'week' | 'tag' | 'meeting';
export const GROUPS: { id: Group; label: string; tip: string }[] = [
  { id: 'month', label: 'Month', tip: 'A line for each month' },
  { id: 'week', label: 'Week', tip: 'One week, a row for each day' },
  { id: 'tag', label: 'Tag', tip: 'A line for each tag' },
  { id: 'meeting', label: 'Meeting', tip: 'The notes of the same meeting together' },
];

/** Kept on this device (an older page kept 'month' or 'year'). */
const GROUP_KEY = 'bento.meetings.group';
const kept = localStorage.getItem(GROUP_KEY);
export const group = new Signal<Group>(GROUPS.find((g) => g.id === kept)?.id ?? 'month');
/** The page follows a week (the arrows in its head, "· Week 50" in its title): only by week. */
export const byWeek = new Signal(group.value === 'week');

export function setGroup(next: Group): void {
  localStorage.setItem(GROUP_KEY, next);
  group.set(next);
  byWeek.set(next === 'week');
}

/** The meeting whose notes another page asked for ("Add meeting notes"): the page of the notes
 *  opens them, or makes them, when it shows. */
export const asked = new Signal<MeetingRef | null>(null);

/** What this plugin offers to who has meetings (lib/plugins.tsx: 'meetings.notes'). */
export const notesOffer = {
  /** As far as the notes were read since Bento opened (index.tsx reads them at the start). */
  has: (m: MeetingRef): boolean => (peekNotes('meeting') ?? []).some((n) => noteIsFor(n, m)),
  /** Changes when the answer of `has` may have (for the mark of a meeting that has notes). */
  changed: notesSeen,
  open: (m: MeetingRef, go: (id: string) => void): void => {
    asked.set({ ...m });
    go(ID);
  },
};
