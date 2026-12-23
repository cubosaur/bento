import type { CalEvent } from '../../lib/api';
import { calendarActions } from './gcal';
import { meetingOf } from '../../lib/meetings';
import { ask, useService } from '../../lib/plugins';
import { Signal, useSignal } from '../../lib/signal';
import type { TagTree } from '../../lib/tags';
import { Icon } from '../../components/Icon';
import type { Choice } from '../../components/ItemMenus';
import { PathName } from '../../components/TagPicker';

/** Where an event came from (1.28), a small mark at its bottom right: made in Bento, a Google
 *  calendar, or imported from Teams. (An event shows no mark of its tag since 1.55:
 *  its colour is the tag.) */
export function EventFrom({ ev, className }: { ev: CalEvent; className?: string }) {
  const [icon, tip] = ev.source ? ['src-google', 'From Google Calendar'] : ev.origin === 'teams' ? ['src-teams', 'Imported from Teams'] : ['src-bento', 'Made in Bento'];
  return (
    <span className={`ev-from${className ? ` ${className}` : ''}`} title={tip} aria-label={tip}>
      <Icon name={icon} size={9} />
    </span>
  );
}

/** No plugin has meeting notes: nothing to watch. */
const NEVER = new Signal(0);

/** Does a meeting have notes? For its mark: asked of
 *  who has the meeting notes, and drawn again when the notes change or that plugin goes. */
export function useHasNotes(): (ev: CalEvent, day: string) => boolean {
  const notes = useService('meetings.notes');
  useSignal(notes?.changed ?? NEVER);
  return (ev, day) => !!notes?.has(meetingOf(ev, day));
}

/** The mark of a meeting that has notes: the icon of the meeting notes, small, at the end of its
 *  row or next to where it came from. A mark only: the notes open from the menu of the meeting. */
export function NotesMark({ className }: { className?: string }) {
  return (
    <span className={`ev-notes${className ? ` ${className}` : ''}`} title="Has meeting notes" aria-label="Has meeting notes">
      <Icon name="meeting" size={11} />
    </span>
  );
}

/** "Add meeting notes" in the menu of an event, in a group of its own:
 *  the page of the meeting notes opens with a note of this meeting, its name, day, time
 *  and tag filled in and the caret in its points. A meeting that has notes says "Open meeting
 *  notes". None where no plugin has meeting notes (lib/plugins.tsx: 'meetings.notes'). `day`:
 *  the day of the repeat that was clicked. */
export function notesChoice(ev: CalEvent, day: string, go: (id: string) => void): Choice[] {
  const notes = ask('meetings.notes');
  if (!notes) return [];
  const meeting = meetingOf(ev, day);
  return [{ icon: 'meeting', label: notes.has(meeting) ? 'Open meeting notes' : 'Add meeting notes', onPick: () => notes.open(meeting, go) }, 'sep'];
}

/** Tag in the menu of an event, with its whole tag at the right: its list opens in the same
 *  menu, with a way back (1.39; until then a list of its own at the mark). An own event keeps its
 *  tag itself (onOwn saves it); an event of a Google calendar keeps it by its id in Google, for
 *  all its repeats (gcal.ts): one without an id cannot have one. */
export function eventTagChoice(ev: CalEvent, tags: TagTree, onOwn: (tagId: string | null) => void): Choice | false {
  // Tags are off (the Tags plugin): no Tag in the menu.
  if (!ask('tags')) return false;
  return {
    icon: 'tag',
    label: 'Tag',
    key: tags.get(ev.tagId) ? <PathName tree={tags} id={ev.tagId!} /> : undefined,
    disabled: !!ev.source && !ev.uid,
    tags: {
      current: ev.tagId,
      onPick: (id) => {
        if (!ev.source) onOwn(id);
        else if (ev.uid) calendarActions.setEventTag(ev.uid, id, ev.title);
      },
    },
  };
}
