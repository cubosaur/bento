import { mondayOf, todayIso } from '../../lib/dates';
import type { Plugin } from '../../lib/plugins';
import { addTaskOn, freshWeek, itemsOn, primeWeek, setItemState, weekChanged } from './useWeek';
import { askNewNote } from './weekNotes';
import { WeekView } from './WeekView';
import { Picture } from './picture';

/* Notes: the page of the week, its days with their tasks, and the weekly notes. */

declare module '../../lib/plugins' {
  interface Slots {
    /** Next to the tasks of a day of the page of the week (in a narrow day: over them). */
    'notes.day': { day: string; isToday: boolean; go: (id: string) => void };
  }
}

const notes: Plugin = {
  id: 'notes',
  name: 'Notes',
  icon: 'notes',
  text: 'Your week: the tasks of each day, and the weekly notes.',
  author: 'Angelo Tsiflas',
  page: WeekView,
  picture: Picture,
  byWeek: true,
  // The arrows stand in the line of the heading of the weekly notes.
  ownLine: true,
  // The loading screen of the start stays until the week is on the page.
  waits: true,
  offers: {
    // A point of a meeting becomes a task of today.
    'tasks.add': addTaskOn,
    // The widgets of the phone: Today, Tasks.
    'widget.tasks': { on: itemsOn, fresh: freshWeek, tick: (id, done) => void setItemState(id, done ? 'done' : 'open'), watch: weekChanged.subscribe },
  },
  // The copy of this week on this device is read while the app gets on the page.
  start: () => void primeWeek(mondayOf(todayIso())),
  // A widget of the phone: the week of today, its Add line (the + of a widget), a new weekly
  // note (the note widgets, 1.84). (The page is there a moment after it was asked for.)
  opens: (what) => what === 'week' || what === 'add' || what === 'note',
  opened: (what) => {
    if (what === 'add') window.setTimeout(() => window.dispatchEvent(new Event('bento-add')), 80);
    if (what === 'note') window.setTimeout(askNewNote, 80);
  },
};

export default notes;
