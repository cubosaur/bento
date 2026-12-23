import { useEffect, useState } from 'react';
import { RowMenu } from '../../components/ItemMenus';
import { tagVar } from '../../components/TagPicker';
import type { CalEvent, Role } from '../../lib/api';
import { useMenuAt } from '../../lib/app';
import { fmtTime } from '../../lib/dates';
import type { Slots } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import { useTags, type TagTree } from '../../lib/tags';
import { redoChoice, undoChoice } from '../../lib/undo';
import { copied, copiedRepeats, newEventAsk, pastedEvent } from './eventClip';
import { eventTagChoice, NotesMark, notesChoice, useHasNotes } from './EventTag';
import { useDayEvents } from './events';
import { calendarActions } from './gcal';
import { PasteAsk } from './PasteAsk';
import { keepChange } from './repeatEdit';
import { participation } from './roles';

/** The id of this plugin (index.tsx): where a click on a meeting goes. */
const CALENDAR = 'calendar';

/** The minute of the day now. */
const minuteNow = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

/** The meetings of a day next to its tasks (the place 'notes.day' of the page of the week; until
 *  the plugins a part of WeekView). Today a red line stands before the first one that has not
 *  started yet (1.35): above it what started, under it what is to come. When the
 *  last one of today is over, a line under it says so (1.77). A right click on
 *  the free place of the column (touch and hold) has what a free place of the calendar has (1.77):
 *  New event (it opens in the calendar), Paste of a copied event, Undo, Redo. */
export function DayMeetings({ day, isToday, go }: Slots['notes.day']) {
  const tags = useTags();
  const { events, save: saveEvent } = useDayEvents(day);
  const goCalendar = () => go(CALENDAR);
  const [now, setNow] = useState(minuteNow);
  useEffect(() => {
    if (!isToday) return;
    setNow(minuteNow());
    const timer = window.setInterval(() => setNow(minuteNow()), 30_000);
    return () => window.clearInterval(timer);
  }, [isToday]);
  const timed = events.some((e) => e.start !== null);
  const next = events.findIndex((e) => e.start !== null && e.start > now);
  /** Where the line stands (all-day events stay above it); -1: none. */
  const at = isToday && timed ? (next < 0 ? events.length : next) : -1;
  /** Every meeting of today with a time is over. */
  const allDone = at === events.length && events.every((e) => e.start === null || (e.end ?? e.start + 60) <= now);
  const line = <div key="now" className="dmeet-now" aria-hidden="true" />;
  const menu = useMenuAt();
  const copy = useSignal(copied);
  /** A paste of an event that repeats asks first, as in the calendar. */
  const [askPaste, setAskPaste] = useState(false);
  const pasteHere = (series: boolean) => {
    const ev = pastedEvent(day, null, series);
    if (ev) saveEvent(ev);
  };
  /** A new event of today starts at the next half hour, on another day at nine. */
  const newAt = isToday ? Math.min(23 * 60 + 30, Math.ceil((now + 1) / 30) * 30) : 9 * 60;
  return (
    <div className="dmeet" {...menu.bind}>
      {events.map((e, i) => [i === at && line, <EventChip key={e.id} e={e} day={day} tags={tags} go={go} goCalendar={goCalendar} saveEvent={saveEvent} />])}
      {at === events.length && line}
      {allDone && <div className="dmeet-done">All done. Enjoy the rest of the day!</div>}
      {menu.at && (
        <RowMenu
          at={menu.at}
          width={176}
          onClose={menu.close}
          choices={[
            {
              icon: 'plus',
              label: 'New event',
              onPick: () => {
                newEventAsk.set({ day, min: newAt });
                goCalendar();
              },
            },
            { icon: 'paste', label: 'Paste', disabled: !copy, onPick: () => (copiedRepeats() ? setAskPaste(true) : pasteHere(false)) },
            'sep',
            undoChoice(),
            redoChoice(),
          ]}
        />
      )}
      {askPaste && (
        <PasteAsk
          onClose={() => setAskPaste(false)}
          onPick={(series) => {
            setAskPaste(false);
            pasteHere(series);
          }}
        />
      )}
    </div>
  );
}

/** A meeting of the calendar next to a day: a click opens the calendar, and its menu (right
 *  click, touch and hold) sets its tag and participation (since 1.30 its mark is only a mark). */
function EventChip({ e, day, tags, go, goCalendar, saveEvent }: { e: CalEvent; day: string; tags: TagTree; go: (id: string) => void; goCalendar: () => void; saveEvent: (ev: CalEvent) => void }) {
  const menu = useMenuAt();
  const hasNotes = useHasNotes();
  const setRole = (role: Role | null) => {
    // An own event that repeats asks first: this one, this and the following ones, or all (1.38).
    if (!e.source) void keepChange(saveEvent, e, day, { ...e, role });
    else if (e.uid) calendarActions.setEventRole(e.uid, role, e.title);
  };
  return (
    <>
      <button className="ev-chip" style={tagVar(tags, e.tagId)} data-role={e.role ?? undefined} title={`${e.title}${e.location ? `, ${e.location}` : ''}. Click to open the calendar.`} {...menu.bind} onClick={goCalendar}>
        <span className="ev-chip-time">{e.start === null ? 'All day' : fmtTime(e.start)}</span>
        <span className="ev-chip-title">{e.title}</span>
        {hasNotes(e, day) && <NotesMark />}
      </button>
      {menu.at && (
        <RowMenu
          at={menu.at}
          width={176}
          onClose={menu.close}
          choices={[
            undoChoice(),
            'sep',
            ...notesChoice(e, day, go),
            eventTagChoice(e, tags, (tagId) => void keepChange(saveEvent, e, day, { ...e, tagId })),
            participation(e.role ?? null, setRole, !!e.source && !e.uid),
          ]}
        />
      )}
    </>
  );
}
