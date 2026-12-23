import { later } from '../../lib/later';
import type { MeetingRef } from '../../lib/meetings';
import { primeNotes } from '../../lib/notes';
import type { Plugin } from '../../lib/plugins';
import type { Signal } from '../../lib/signal';
import { byWeek, ID, notesOffer } from './asked';
import { Picture } from './picture';

const MeetingNotes = later(() => import('./MeetingNotes').then((m) => m.MeetingNotes));

/* Meeting notes: what the person writes about a meeting (a title, a day, a tag, points),
 * and nothing else. */

declare module '../../lib/plugins' {
  interface Services {
    /** The notes of a meeting of the calendar: are there some (as far as they were read), and
     *  open them on the page of the notes (they are made when there are none). `go`: the way to
     *  that page, as a page or a place has it. */
    'meetings.notes': { has: (m: MeetingRef) => boolean; changed: Signal<number>; open: (m: MeetingRef, go: (id: string) => void) => void };
  }
}

const meetings: Plugin = {
  id: ID,
  name: 'Meeting notes',
  icon: 'meeting',
  text: 'Your notes of your meetings.',
  author: 'Angelo Tsiflas',
  page: MeetingNotes,
  picture: Picture,
  // (Only while the notes are grouped by week.)
  byWeek,
  offers: { 'meetings.notes': notesOffer },
  // The notes are read at the start, so the menu of a meeting knows whether it has some.
  start: () => void primeNotes('meeting'),
};

export default meetings;
