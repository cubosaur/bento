import type { CalEvent, Note } from './api';

/* A meeting of the calendar, as two plugins speak of it: Calendar has the meetings, Meeting notes
 * has their notes ("Add meeting notes" in the menu of a meeting; the meetings of a week on the
 * page of the notes). Neither imports the other (lib/plugins.tsx): they meet here. */

/** One meeting on one day. */
export interface MeetingRef {
  /** An own event: its id; an event of a Google calendar: its id there (the same for all its
   *  repeats). With `day` it says which meeting, also of one that repeats. */
  key: string;
  day: string;
  title: string;
  /** Minutes from midnight; null: all day. */
  start: number | null;
  tagId: string | null;
}

/** An event of the calendar on a day, as such a meeting. */
export const meetingOf = (e: CalEvent, day: string): MeetingRef => ({ key: e.source ? (e.uid ?? e.id) : e.id, day, title: e.title, start: e.start, tagId: e.tagId });

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Is this note the note of that meeting? By the event it was made from; else by the day, the
 *  time and the name (one repeat of an own event that was changed on its own is a new event). */
export const noteIsFor = (n: Note, m: MeetingRef): boolean => n.day === m.day && ((!!n.eventId && n.eventId === m.key) || ((n.start ?? null) === m.start && !!n.title.trim() && same(n.title, m.title)));
