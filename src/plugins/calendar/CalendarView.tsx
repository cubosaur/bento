import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { DateField } from '../../components/DateField';
import { EventFrom, eventTagChoice, NotesMark, notesChoice, useHasNotes } from './EventTag';
import { Icon } from '../../components/Icon';
import { RowMenu, type Choice } from '../../components/ItemMenus';
import { Dialog } from '../../components/Panels';
import { PasteAsk } from './PasteAsk';
import { TagChip, tagVar } from '../../components/TagPicker';
import { newId, type CalEvent, type Repeat, type Role } from '../../lib/api';
import { TOUCH_DEVICE, pinToday, useMenuAt } from '../../lib/app';
import { addDays, DAY_SHORT, daysBetween, fmtTime, fromClock, fromIso, longDate, toClock, todayIso, weekdayOf } from '../../lib/dates';
import { calendarActions, calendars } from './gcal';
import { participation, roleIcon, roleLabel, roleList } from './roles';
import { useSignal } from '../../lib/signal';
import { useTags, useTagsOn, type TagTree } from '../../lib/tags';
import { teamsAsk } from './teamsImport';
import { deleteRepeat, keepChange } from './repeatEdit';
import { copied, copiedRepeats, copyEvent, newEventAsk, pastedEvent } from './eventClip';
import { eventsOn, useEvents } from './events';
import { TeamsImport } from './TeamsDialog';
import { redoChoice, undoChoice } from '../../lib/undo';
import { inPage, zoom } from '../../lib/zoom';

/** Height of one hour in the grid, in px: a meeting of a quarter of an hour has one line (until
 *  1.24 an hour was 44 px; the weeks of Teams are full of short meetings). */
const HOUR = 64;
/** The grid opens at this hour (scroll up for the night). */
const FIRST_HOUR = 7;

const REPEATS: { key: Repeat; label: string }[] = [
  { key: 'none', label: 'Does not repeat' },
  { key: 'daily', label: 'Every day' },
  { key: 'weekdays', label: 'Monday to Friday' },
  { key: 'weekly', label: 'Every week' },
  { key: 'monthly', label: 'Every month' },
  { key: 'yearly', label: 'Every year' },
];

const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());

/** What the form can change: an own event with other values here has changes to keep. */
const sameEvent = (a: CalEvent, b: CalEvent) =>
  a.day === b.day && a.start === b.start && a.end === b.end && a.title === b.title && a.location === b.location && a.tagId === b.tagId && a.repeat === b.repeat && a.until === b.until && (a.role ?? null) === (b.role ?? null) && (a.endDay ?? null) === (b.endDay ?? null);

/** The time at a place in a day of the grid, in minutes, to the quarter of an hour. */
/** An hour in pixels of the window (lib/zoom.ts: the pointer is measured in them). */
const hourOnScreen = () => HOUR * zoom();
const minuteAt = (col: HTMLElement, clientY: number) => Math.min(1440, Math.max(0, Math.round((((clientY - col.getBoundingClientRect().top) / hourOnScreen()) * 60) / 15) * 15));
/** How long a new event lasts, in minutes (half an hour since 1.41; an hour before). */
const NEW_LENGTH = 30;
/** An event narrower than this shows no mark of where it came from: its title needs the room. */
const FROM_WIDTH = 84;
/** An event narrower than this shows no mark of its notes either. */
const NOTES_WIDTH = 44;
/** The height of a line of text in an event (12px at 1.3). */
const BLK_LINE = 15.6;

/** The strip at the right of each day that events leave free (as Teams and Outlook do): a click
 *  or a drag there adds an event also at a time that is full. In px. Since 1.36 the same strip is
 *  free at the left too: the dot of the time now stays clear of the events. */
const FREE = 10;

/** Events of one day that overlap share the width of the day (between the FREE strips), as in Teams and
 *  Outlook: each gets a column, and reaches over the columns at its right that are free while it
 *  lasts (`span`). */
function layout(events: CalEvent[]): Map<string, { col: number; cols: number; span: number }> {
  const out = new Map<string, { col: number; cols: number; span: number }>();
  const timed = events.filter((e) => e.start !== null);
  const end = (e: CalEvent) => Math.max(e.end ?? e.start! + 60, e.start! + 10);
  let group: CalEvent[] = [];
  let groupEnd = -1;
  const flush = () => {
    const ends: number[] = [];
    const cols = new Map<string, number>();
    for (const e of group) {
      let c = ends.findIndex((t) => t <= e.start!);
      if (c < 0) c = ends.length;
      ends[c] = end(e);
      cols.set(e.id, c);
    }
    for (const e of group) {
      const c = cols.get(e.id)!;
      let span = 1;
      while (c + span < ends.length && !group.some((o) => cols.get(o.id) === c + span && o.start! < end(e) && end(o) > e.start!)) span++;
      out.set(e.id, { col: c, cols: ends.length, span });
    }
    group = [];
  };
  for (const e of timed) {
    if (group.length && e.start! >= groupEnd) flush();
    group.push(e);
    groupEnd = Math.max(groupEnd, end(e));
  }
  flush();
  return out;
}

/** A time of the clock of 24 hours, typed as text ("09:30", also "930" or "9"). Not the time
 *  field of the system: on a PC that is set to am and pm it would show those. */
function TimeField({ value, label, allow24, onChange }: { value: number; label: string; allow24?: boolean; onChange: (min: number) => void }) {
  const [text, setText] = useState(() => toClock(value, allow24));
  useEffect(() => setText(toClock(value, allow24)), [value, allow24]);
  const commit = () => {
    const min = fromClock(text, allow24);
    if (min !== null && min !== value) onChange(min);
    else setText(toClock(value, allow24));
  };
  return (
    <input
      className="field time-field"
      inputMode="numeric"
      value={text}
      maxLength={5}
      placeholder="09:00"
      aria-label={`${label} (24 hours)`}
      title={`${label}: hours and minutes, 24 hours`}
      autoComplete="off"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

/** The icon at the start of a line of the panel of an event, with its tip (1.40: no words beside
 *  the fields, every field as wide as the line). */
function RowIcon({ name, tip }: { name: string; tip: string }) {
  return (
    <span className="form-icon" title={tip}>
      <Icon name={name} size={16} />
    </span>
  );
}

/** Participation: how you take part in an event (Hosting, Active, Passive, Ignore, or N/A: an
 *  event that is no meeting, where a new one starts). The list is the one of its menu. */
function RoleField({ value, onChange }: { value: Role | null | undefined; onChange: (role: Role) => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  /** The press on the button that closed the list does not open it again. */
  const closed = useRef(0);
  return (
    <div className="form-row">
      <RowIcon name={roleIcon(value)} tip="Participation" />
      <button
        className="btn role-btn form-drop"
        aria-haspopup="menu"
        onClick={(e) => {
          if (Date.now() - closed.current < 250) return;
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 6 });
        }}
      >
        {roleLabel(value)}
        <Icon name="down" size={13} />
      </button>
      {at && (
        <RowMenu
          at={at}
          width={160}
          onClose={() => {
            closed.current = Date.now();
            setAt(null);
          }}
          choices={roleList(value, onChange)}
        />
      )}
    </div>
  );
}

/** How an event repeats (1.63): a button
 *  and Bento's own list under it, as Participation, instead of the drop list of Windows (its own
 *  font, colours and corners). */
function RepeatField({ value, onChange }: { value: Repeat; onChange: (repeat: Repeat) => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const closed = useRef(0);
  const label = REPEATS.find((r) => r.key === value)?.label ?? REPEATS[0].label;
  return (
    <div className="form-row">
      <RowIcon name="repeat" tip="Repeat" />
      <button
        className="btn role-btn form-drop"
        aria-haspopup="menu"
        aria-label={`Repeat: ${label}`}
        onClick={(e) => {
          if (Date.now() - closed.current < 250) return;
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 6 });
        }}
      >
        {label}
        <Icon name="down" size={13} />
      </button>
      {at && (
        <RowMenu
          at={at}
          width={180}
          onClose={() => {
            closed.current = Date.now();
            setAt(null);
          }}
          choices={REPEATS.flatMap((r, i): Choice[] => [
            ...(i === 1 ? ['sep' as const] : []),
            { icon: r.key === 'none' ? 'close' : 'repeat', label: r.label, key: r.key === value ? '✓' : undefined, onPick: () => onChange(r.key) },
          ])}
        />
      )}
    </div>
  );
}

/** The tag of an event: a row as Participation, the list opens from its button (1.35). */
function TagField({ tagId, onPick }: { tagId: string | null; onPick: (id: string | null) => void }) {
  // Tags are off (the Tags plugin): no line for a tag.
  if (!useTagsOn()) return null;
  return (
    <div className="form-row">
      <RowIcon name="tag" tip="Tag" />
      <TagChip tagId={tagId} onPick={onPick} placeholder="No tag" />
    </div>
  );
}

/** An own event: what it is. A new one is kept only with Create event (1.28; until then it was
 *  saved as soon as it had a title), and a change of one that is kept only with Update (1.30;
 *  until then it was saved at once). */
function EventForm({ ev, occ, isNew, dirty, tags, onChange, onMove, onDelete, onCreate, onUpdate }: { ev: CalEvent; occ: string; isNew: boolean; dirty: boolean; tags: TagTree; onChange: (ev: CalEvent) => void; onMove: (day: string) => void; onDelete: () => void; onCreate: () => void; onUpdate: () => void }) {
  const title = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isNew) title.current?.focus();
    // Only when another event opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev.id]);
  const set = (change: Partial<CalEvent>) => onChange({ ...ev, ...change });
  const allDay = ev.start === null;
  return (
    <div className="ev-form" style={tagVar(tags, ev.tagId)}>
      {/* In the colour of the event, as strong as its participation makes it in the calendar (1.40).
          The box around it carries the mark of the event (1.83): an input has no ::before. */}
      <div className="ev-title-wrap" data-role={ev.role ?? undefined}>
        <input
          ref={title}
          className="field ev-title-field"
          data-role={ev.role ?? undefined}
          placeholder="Title"
          value={ev.title}
          maxLength={200}
          aria-label="Title"
          onChange={(e) => set({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            // Enter is Create event, or Update.
            if (isNew && ev.title.trim()) onCreate();
            else if (!isNew && dirty && ev.title.trim()) onUpdate();
            else e.currentTarget.blur();
          }}
        />
      </div>
      <label className="form-row">
        <RowIcon name="calendar" tip="Day" />
        {/* An event that repeats shows the day of the repeat that was clicked: another day moves it (1.38). */}
        {ev.repeat !== 'none' && !isNew ? (
          <DateField value={occ} label="Day" onChange={(day) => day && onMove(day)} />
        ) : (
          <DateField value={ev.day} label="Day" onChange={(day) => day && set({ day, until: ev.until && ev.until < day ? null : ev.until, endDay: ev.endDay && ev.endDay > day ? ev.endDay : null })} />
        )}
        {allDay && (
          <>
            <span className="dim">to</span>
            <DateField clearable clearLabel="One day" value={ev.endDay ?? null} min={ev.day} label="Last day" onChange={(endDay) => set({ endDay: endDay && endDay > ev.day ? endDay : null })} />
          </>
        )}
      </label>
      <div className="form-row">
        <RowIcon name="clock" tip="Time" />
        {allDay ? (
          <span className="dim grow">All day</span>
        ) : (
          <>
            <TimeField value={ev.start!} label="Start" onChange={(start) => set({ start, end: Math.min(1440, start + Math.max(15, (ev.end ?? ev.start! + 60) - ev.start!)) })} />
            <span className="dim">to</span>
            <TimeField value={ev.end ?? ev.start! + 60} label="End" allow24 onChange={(end) => set({ end: Math.max(end, ev.start!) })} />
          </>
        )}
        <label className="switch-label" title="All day">
          <Icon name="allDay" size={15} />
          <input className="switch" type="checkbox" checked={allDay} aria-label="All day" onChange={(e) => set(e.target.checked ? { start: null, end: null } : { start: 9 * 60, end: 9 * 60 + NEW_LENGTH, endDay: null })} />
        </label>
      </div>
      <label className="form-row">
        <RowIcon name={isUrl(ev.location) ? 'link' : 'place'} tip="Place or link" />
        <input className="field" placeholder="Place or link" value={ev.location} maxLength={500} aria-label="Place or link" onChange={(e) => set({ location: e.target.value })} />
        {isUrl(ev.location) && (
          <a className="btn" href={ev.location.trim()} target="_blank" rel="noreferrer">
            Open
          </a>
        )}
      </label>
      <RepeatField value={ev.repeat} onChange={(repeat) => set({ repeat, until: repeat === 'none' ? null : ev.until })} />
      {ev.repeat !== 'none' && (
        <label className="form-row">
          <RowIcon name="until" tip="Repeats until" />
          <DateField clearable clearLabel="No end" value={ev.until} min={ev.day} label="Repeats until" onChange={(until) => set({ until })} />
        </label>
      )}
      <RoleField value={ev.role ?? null} onChange={(role) => set({ role })} />
      <TagField tagId={ev.tagId} onPick={(id) => set({ tagId: id })} />
      {/* At the bottom of the panel. */}
      <div className="ev-foot">
        {!isNew && (
          <button className="btn primary" disabled={!dirty || !ev.title.trim()} onClick={onUpdate}>
            <Icon name="check" size={15} />
            Update
          </button>
        )}
        <button className="btn" onClick={onDelete}>
          <Icon name="trash" size={15} />
          {isNew ? 'Discard' : 'Delete'}
        </button>
        {isNew && (
          <button className="btn primary" disabled={!ev.title.trim()} onClick={onCreate}>
            <Icon name="plus" size={15} />
            Create event
          </button>
        )}
      </div>
    </div>
  );
}

/** An event of a linked Google calendar: what it is, and that it is changed in Google. */
function EventInfo({ ev, tags }: { ev: CalEvent; tags: TagTree }) {
  const name = useSignal(calendars).find((c) => c.id === ev.source)?.name ?? 'Google Calendar';
  return (
    <div className="ev-form ev-info" style={tagVar(tags, ev.tagId)}>
      <b className="ev-info-title">{ev.title}</b>
      <div className="form-row">
        <RowIcon name="clock" tip="Time" />
        <span>{ev.start === null ? 'All day' : `${fmtTime(ev.start)} to ${fmtTime(ev.end ?? ev.start + 60)}`}</span>
      </div>
      {ev.location && (
        <div className="form-row">
          <RowIcon name={isUrl(ev.location) ? 'link' : 'place'} tip="Place or link" />
          <span className="ev-info-place selectable">{ev.location}</span>
          {isUrl(ev.location) && (
            <a className="btn" href={ev.location.trim()} target="_blank" rel="noreferrer">
              Open
            </a>
          )}
        </div>
      )}
      <div className="form-row">
        <RowIcon name="calendar" tip="Calendar" />
        <span className="dim">{name}</span>
      </div>
      {ev.uid && <TagField tagId={ev.tagId} onPick={(id) => calendarActions.setEventTag(ev.uid!, id, ev.title)} />}
      {ev.uid && <RoleField value={ev.role ?? null} onChange={(role) => calendarActions.setEventRole(ev.uid!, role, ev.title)} />}
      <p className="dim form-hint">From Google Calendar. To change it, change it there: Bento shows the change within two minutes.</p>
    </div>
  );
}

/** All-day events as bars over the days they last (as Teams shows them): the parts of one event
 *  on days next to each other are one bar. Each bar gets the first row where it fits. */
function allDayBars(days: { day: string }[], events: CalEvent[]): { bars: { ev: CalEvent; key: string; from: number; to: number; row: number }[]; rows: number } {
  const bars: { ev: CalEvent; key: string; from: number; to: number; row: number }[] = [];
  const open = new Map<string, (typeof bars)[number]>();
  days.forEach((d, i) => {
    for (const ev of eventsOn(events, d.day)) {
      if (ev.start !== null) continue;
      // An event of Google is one piece a day: its id ends with the day.
      const key = ev.source ? ev.id.replace(/:\d{4}-\d{2}-\d{2}$/, '') : ev.id;
      const run = open.get(key);
      if (run && run.to === i - 1) {
        run.to = i;
        continue;
      }
      const bar = { ev, key: `${key}:${i}`, from: i, to: i, row: 0 };
      open.set(key, bar);
      bars.push(bar);
    }
  });
  const ends: number[] = [];
  for (const b of bars) {
    let r = ends.findIndex((end) => end < b.from);
    if (r < 0) r = ends.length;
    ends[r] = b.to;
    b.row = r;
  }
  return { bars, rows: ends.length };
}

export function CalendarView({ start, mobile, onWeek, go }: { start: string; mobile: boolean; onWeek: (monday: string) => void; /** Open the page of a plugin (the notes of a meeting). */ go: (id: string) => void }) {
  const tags = useTags();
  const hasNotes = useHasNotes();
  const { events, save, remove } = useEvents(start, addDays(start, 6));
  /** The event in the form. A new one is not in `events` until Create event. */
  const [form, setForm] = useState<CalEvent | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const today = todayIso();
  const days = DAY_SHORT.map((name, i) => {
    const day = addDays(start, i);
    return { day, name, date: fromIso(day).getDate(), isToday: day === today };
  });
  const isNew = !!form && !form.source && !events.some((e) => e.id === form.id);
  /** The event of the form as it is kept, and whether the form has changes to keep (Update). */
  const kept = form && !form.source ? events.find((e) => e.id === form.id) : undefined;
  const dirty = !!form && !!kept && !sameEvent(kept, form);
  /** The day the event in the form shows on (an event that repeats starts earlier; a move in the
   *  form changes it). */
  const [formDay, setFormDay] = useState<string | null>(null);
  /** The day of the repeat that was clicked, as it is kept: a move in the form does not change it.
   *  A change or a delete of one repeat is for this day (until 1.76 the day it was moved to, so
   *  the move counted twice). */
  const [repeatDay, setRepeatDay] = useState<string | null>(null);
  const openOn = (day: string | null) => {
    setFormDay(day);
    setRepeatDay(day);
  };
  /** Changes not kept yet and the form is to close or show another event: first a question. */
  const [leaving, setLeaving] = useState<{ next: CalEvent | null; day: string | null } | null>(null);
  const dirtyNow = useRef(false);
  dirtyNow.current = dirty;
  // Undo or Redo changed or took away the event of the panel (1.57): the panel follows, unless
  // it has changes of its own.
  const keptRef = useRef(kept);
  useEffect(() => {
    const was = keptRef.current;
    keptRef.current = kept;
    if (!form || !was || was === kept || !sameEvent(was, form)) return;
    setForm(kept ?? null);
    if (!kept) openOn(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept]);
  /** The form closes (null) or shows another event; with changes not kept, after a question. */
  const show = (next: CalEvent | null, day?: string | null) => {
    if (dirtyNow.current) {
      // The day that was clicked goes with the question (until 1.76 the event then opened on the
      // first day of its repeats).
      setLeaving({ next, day: day ?? next?.day ?? null });
      return;
    }
    setForm(next);
    openOn(day ?? next?.day ?? null);
  };
  const [now, setNow] = useState(() => new Date());

  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = FIRST_HOUR * HOUR - 8;
  }, [mobile]);
  // The calendar as a list (a phone, a narrow window) opens at today, as the days of Notes do
  // (1.75): each time the page is opened, and for each week that is opened.
  const calList = useRef<HTMLDivElement>(null);
  useEffect(() => (mobile && calList.current ? pinToday(calList.current, '.cal-day', '.cal-day.today') : undefined), [mobile, start]);
  /** How wide a day of the grid is now, in px. */
  const [dayWidth, setDayWidth] = useState(140);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    // (The days are new elements in another week: the grid around them stays.)
    const watch = new ResizeObserver(() => {
      const col = box.querySelector('.grid-col');
      if (col) setDayWidth(inPage(col.getBoundingClientRect().width));
    });
    watch.observe(box);
    return () => watch.disconnect();
  }, [mobile]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  // Another week: the form closes (with changes not kept, after the question).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => show(null), [start]);

  // A screenshot of Teams pasted or dropped on this page: its meetings can be imported. Not on a
  // phone (Import from Teams is only for the PC).
  const importing = useSignal(teamsAsk);
  useEffect(() => {
    const imageOf = (list: FileList | undefined | null) => (TOUCH_DEVICE ? undefined : [...(list ?? [])].find((f) => f.type.startsWith('image/')));
    const paste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, [contenteditable="true"]')) return;
      const file = imageOf(e.clipboardData?.files);
      if (file) {
        e.preventDefault();
        teamsAsk.set({ image: file });
        return;
      }
      // An event that was copied, unless something else was copied since.
      const c = copied.value;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!c || teamsAsk.value || (c.text !== null && text && text !== c.text)) return;
      e.preventDefault();
      pasteHere.current();
    };
    const over = (e: DragEvent) => {
      if ([...(e.dataTransfer?.items ?? [])].some((i) => i.kind === 'file' && i.type.startsWith('image/'))) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      const file = imageOf(e.dataTransfer?.files);
      if (!file) return;
      e.preventDefault();
      teamsAsk.set({ image: file });
    };
    window.addEventListener('paste', paste);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('paste', paste);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
      teamsAsk.set(null);
    };
  }, []);
  const importEl = importing && (
    <TeamsImport
      image={importing.image}
      near={start}
      onClose={() => teamsAsk.set(null)}
      onDone={(monday) => {
        teamsAsk.set(null);
        onWeek(monday);
      }}
    />
  );

  /** A change in the form: kept with Create event or Update. */
  const change = (ev: CalEvent) => setForm(ev);
  /** Update: the changes of the form are kept, and the panel closes. An event that repeats asks
   *  first: this event, this and the following ones, or all (1.38); let be, the panel stays. */
  const updateForm = async (next: CalEvent | null = null, nextDay: string | null = null) => {
    if (!form || !form.title.trim()) return;
    const was = events.find((e) => e.id === form.id);
    // (The days left out are as they are kept: another repeat may have been moved meanwhile.)
    const edited = { ...form, title: form.title.trim(), skip: was ? was.skip : form.skip };
    if (was) {
      if (!(await keepChange(save, was, repeatDay ?? form.day, edited))) return;
    } else save(edited);
    setForm(next);
    openOn(nextDay ?? next?.day ?? null);
  };
  /** The day of an event that repeats, from its panel: the repeat moves, and with "All events"
   *  the series moves as much. */
  const moveForm = (day: string) => {
    if (!form) return;
    const shift = daysBetween(formDay ?? form.day, day);
    change({ ...form, day: addDays(form.day, shift), until: form.until ? addDays(form.until, shift) : null, endDay: form.endDay ? addDays(form.endDay, shift) : form.endDay });
    setFormDay(day);
  };
  /** A change from a menu (tag, participation) of the repeat on `day`: kept at once (an event
   *  that repeats asks first), in the form too when it is open. */
  const applyNow = (ev: CalEvent, part: Partial<CalEvent>, day: string) => {
    const was = events.find((e) => e.id === ev.id);
    const inForm = () => setForm((f) => (f && f.id === ev.id ? { ...f, ...part } : f));
    if (!was) return inForm();
    void keepChange(save, was, day, { ...was, ...part }).then((changed) => changed?.id === ev.id && inForm());
  };
  /** Create event: the new event is kept, and the panel closes. */
  const createForm = () => {
    if (!form || !form.title.trim()) return;
    save({ ...form, title: form.title.trim() });
    setForm(null);
  };

  /** A copy of the copied event on a day (`pastedEvent` in `eventClip.ts`), saved at once. */
  const pasteAt = (day: string, at: number | null, series = false) => {
    const ev = pastedEvent(day, at, series);
    if (ev) save(ev);
  };
  /** A paste of an event that repeats asks first: all its repeats, or one time. */
  const [askPaste, setAskPaste] = useState<{ day: string; at: number | null } | null>(null);
  const paste = (day: string, at: number | null) => {
    if (copiedRepeats()) setAskPaste({ day, at });
    else pasteAt(day, at);
  };
  /** The place of a day under the pointer: Ctrl+V pastes there. */
  const hover = useRef<{ day: string; min: number } | null>(null);
  /** The half hour under the pointer in a day (what a click there gives). */
  const slotAt = (col: HTMLElement, clientY: number) => Math.min(23 * 60 + 30, Math.max(0, Math.floor((((clientY - col.getBoundingClientRect().top) / hourOnScreen()) * 60) / 30) * 30));
  // Ctrl+V without a picture: under the pointer, else on the same weekday of this week at its time.
  const pasteHere = useRef(() => {});
  pasteHere.current = () => {
    const c = copied.value?.ev;
    if (!c) return;
    if (hover.current) paste(hover.current.day, hover.current.min);
    else paste(addDays(start, weekdayOf(copied.value!.day)), null);
  };
  /** The event that is open in the panel, as it is kept, and its day: Ctrl+C copies it. */
  const picked = useRef<{ ev: CalEvent; day: string } | null>(null);
  picked.current = form && !isNew ? { ev: events.find((e) => e.id === form.id) ?? form, day: repeatDay ?? form.day } : null;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'c' || !picked.current) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, [contenteditable="true"]') || window.getSelection()?.toString()) return;
      copyEvent(picked.current.ev, picked.current.day);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  /** Delete (Discard for a new event). The repeat of an event that repeats asks first. */
  const discard = () => {
    const was = form && !isNew ? events.find((e) => e.id === form.id) : undefined;
    if (!was || !form) return setForm(null);
    void deleteRepeat(save, remove, was, repeatDay ?? form.day).then((done) => done && setForm(null));
  };
  const create = (day: string, startMin: number | null) => {
    show({ id: newId(), day, start: startMin, end: startMin === null ? null : Math.min(1440, startMin + NEW_LENGTH), title: '', location: '', tagId: null, repeat: 'none', until: null });
  };
  // New event in the menu next to a day of Notes (1.77): the calendar opens with it in its panel.
  useEffect(() => {
    const asked = newEventAsk.value;
    if (!asked) return;
    newEventAsk.set(null);
    create(asked.day, asked.min);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** A click on an event: it opens in the panel (its draft, when it has changes), or closes. */
  const open = (ev: CalEvent, day: string) => (form?.id === ev.id ? show(null) : show(ev, day));
  /** An own event while it is moved or an edge of it is dragged: as it will be. */
  const [moving, setMoving] = useState<CalEvent | null>(null);
  /** A drag just ended: the click that follows it is not a click. */
  const dragged = useRef(false);
  const dragEnd = () => {
    dragged.current = true;
    window.setTimeout(() => (dragged.current = false), 0);
  };
  // A new event shows in the grid while it is typed.
  const withForm = form && isNew ? [...events, form] : events.map((e) => (e.id === form?.id ? form : e));
  const shown = moving ? withForm.map((e) => (e.id === moving.id ? moving : e)) : withForm;

  // Escape closes the form (with changes not kept, after the question); a new event is gone with it.
  const hasForm = !!form;
  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => {
    if (!hasForm) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[data-popover]')) return;
      showRef.current(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [hasForm]);

  /** Press on a free place of a day and drag: the new event runs from there to where the
   *  pointer is let go. (A press that does not move is a click: an hour, see onClick.) */
  const range = (e: ReactPointerEvent<HTMLDivElement>, day: string) => {
    if (e.button !== 0 || e.pointerType === 'touch' || e.target !== e.currentTarget || dirtyNow.current) return;
    const col = e.currentTarget;
    const y0 = e.clientY;
    const from = minuteAt(col, y0);
    const id = newId();
    let on = false;
    const move = (m: PointerEvent) => {
      if (!on && Math.abs(m.clientY - y0) < 5) return;
      if (!on) document.body.classList.add('ns-drag');
      on = true;
      const to = minuteAt(col, m.clientY);
      const a = Math.min(from, to, 1440 - 15);
      setForm({ id, day, start: a, end: Math.max(from, to, a + 15), title: '', location: '', tagId: null, repeat: 'none', until: null });
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', end);
      document.body.classList.remove('ns-drag');
      if (on) dragEnd();
    };
    const key = (k: KeyboardEvent) => {
      if (k.key !== 'Escape') return;
      end();
      setForm(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', end);
  };

  /** A moved or resized own event is kept: in the panel when that repeat of it is open there
   *  (kept with Update, as every change there), else at once. `day`: the day it shows on now. */
  const keepMoved = (was: CalEvent, from: string, next: CalEvent, day: string) => {
    if (form?.id !== next.id) return void keepChange(save, was, from, next);
    const is = events.find((e) => e.id === next.id);
    if (!is || is.repeat === 'none' || was.repeat === 'none' || from === (formDay ?? form.day)) {
      change({ ...form, day: next.day, start: next.start, end: next.end, until: next.until });
      setFormDay(day);
      return;
    }
    // Another repeat of the event in the panel: only its move is kept, not what is changed in the
    // panel and waits for Update (the grid shows that on every repeat).
    const until = is.until ? addDays(is.until, daysBetween(is.day, next.day)) : is.until;
    void keepChange(save, is, addDays(from, daysBetween(was.day, is.day)), { ...is, day: next.day, start: next.start, end: next.end, until });
  };

  /** An edge of an own event, dragged: the lower one is its end, the upper one (1.36) its start.
   *  Saved when the pointer is let go; Escape lets it be. */
  const resize = (e: ReactPointerEvent<HTMLElement>, ev: CalEvent, day: string, edge: 'start' | 'end') => {
    const col = e.currentTarget.closest<HTMLElement>('.grid-col');
    if (e.button !== 0 || e.pointerType === 'touch' || !col || ev.start === null) return;
    e.stopPropagation();
    e.preventDefault();
    const a = ev.start;
    const b = ev.end ?? a + 60;
    let next: CalEvent | null = null;
    document.body.classList.add('ns-drag');
    const move = (m: PointerEvent) => {
      const at = minuteAt(col, m.clientY);
      next = edge === 'end' ? { ...ev, end: Math.max(a + 15, at) } : { ...ev, start: Math.min(b - 15, at), end: b };
      setMoving(next);
    };
    const done = (m: Event) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', done);
      window.removeEventListener('pointercancel', done);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', done);
      document.body.classList.remove('ns-drag');
      setMoving(null);
      if (!next) return;
      dragEnd();
      if (m.type !== 'pointerup' || (next.start === a && next.end === b)) return;
      keepMoved(ev, day, next, day);
    };
    const key = (k: KeyboardEvent) => {
      if (k.key !== 'Escape') return;
      k.stopPropagation();
      done(k);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', done);
    window.addEventListener('pointercancel', done);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', done);
  };

  /** An own event dragged by its body (1.36): to another time, by quarters of an
   *  hour, and to another day of the week. An event that repeats moves with all its repeats, as a
   *  change in its panel does. A press that does not move is a click; Escape lets it be. */
  const grab = (e: ReactPointerEvent<HTMLElement>, ev: CalEvent, day: string) => {
    if (e.button !== 0 || e.pointerType === 'touch' || ev.source || ev.start === null) return;
    if ((e.target as HTMLElement).closest('.blk-size, .ev-tag')) return;
    const col = e.currentTarget.closest<HTMLElement>('.grid-col');
    const grid = col?.parentElement;
    if (!col || !grid) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const a = ev.start;
    const length = Math.max(15, (ev.end ?? a + 60) - a);
    const minute = (y: number) => ((y - col.getBoundingClientRect().top) / hourOnScreen()) * 60;
    /** Where in the event it was taken. */
    const grip = minute(y0) - a;
    let next: CalEvent | null = null;
    let on = day;
    const move = (m: PointerEvent) => {
      if (!next && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      if (!next) document.body.classList.add('move-drag');
      // The day under the pointer (the nearest one when it is beside the days).
      const cols = [...grid.querySelectorAll<HTMLElement>('.grid-col[data-day]')];
      const near = cols.reduce<{ el: HTMLElement; d: number } | null>((best, c) => {
        const r = c.getBoundingClientRect();
        const d = m.clientX < r.left ? r.left - m.clientX : m.clientX > r.right ? m.clientX - r.right : 0;
        return !best || d < best.d ? { el: c, d } : best;
      }, null);
      on = near?.el.dataset.day ?? day;
      const shift = daysBetween(day, on);
      const start = Math.min(1440 - length, Math.max(0, Math.round((minute(m.clientY) - grip) / 15) * 15));
      next = { ...ev, day: addDays(ev.day, shift), start, end: start + length, until: ev.until ? addDays(ev.until, shift) : ev.until };
      setMoving(next);
    };
    const done = (m: Event) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', done);
      window.removeEventListener('pointercancel', done);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', done);
      document.body.classList.remove('move-drag');
      setMoving(null);
      if (!next) return;
      dragEnd();
      if (m.type !== 'pointerup' || (next.day === ev.day && next.start === a)) return;
      keepMoved(ev, day, next, on);
    };
    const key = (k: KeyboardEvent) => {
      if (k.key !== 'Escape') return;
      k.stopPropagation();
      done(k);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', done);
    window.addEventListener('pointercancel', done);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', done);
  };

  // The menu of an event (right click, or touch and hold): edit and delete. An event of a
  // Google calendar shows both, but they cannot be picked: it is changed in Google.
  const menu = useMenuAt();
  const [asked, setAsked] = useState<CalEvent | null>(null);
  /** The event of the menu on the page, and its day. */
  const askedAt = useRef<{ el: HTMLElement; day: string } | null>(null);
  const bindMenu = (ev: CalEvent, day: string) => ({
    ...menu.bind,
    onContextMenu: (e: ReactMouseEvent) => {
      setAsked(ev);
      askedAt.current = { el: e.currentTarget as HTMLElement, day };
      menu.bind.onContextMenu(e);
    },
    onPointerDown: (e: ReactPointerEvent) => {
      setAsked(ev);
      askedAt.current = { el: e.currentTarget as HTMLElement, day };
      menu.bind.onPointerDown(e);
    },
  });
  /** How you take part in an event, from its menu: kept at once. */
  const setRole = (ev: CalEvent, role: Role | null) => {
    if (ev.source) {
      if (ev.uid) calendarActions.setEventRole(ev.uid, role, ev.title);
    } else applyNow(ev, { role }, askedAt.current?.day ?? ev.day);
  };
  const menuEl = menu.at && asked && (
    <RowMenu
      at={menu.at}
      width={176}
      onClose={menu.close}
      choices={[
        undoChoice(),
        'sep',
        ...notesChoice(asked, askedAt.current?.day ?? asked.day, go),
        { icon: 'pen', label: 'Edit', disabled: !!asked.source, onPick: () => form?.id !== asked.id && show(shown.find((e) => e.id === asked.id) ?? asked, askedAt.current?.day) },
        { icon: 'copy', label: 'Copy', key: 'Ctrl+C', onPick: () => copyEvent(events.find((e) => e.id === asked.id) ?? asked, askedAt.current?.day ?? asked.day) },
        {
          icon: 'trash',
          label: 'Delete',
          danger: true,
          disabled: !!asked.source,
          onPick: () => {
            const was = events.find((e) => e.id === asked.id);
            const close = () => setForm((f) => (f?.id === asked.id ? null : f));
            if (!was) return close();
            void deleteRepeat(save, remove, was, askedAt.current?.day ?? asked.day).then((done) => done && close());
          },
        },
        'sep',
        eventTagChoice(asked, tags, (tagId) => applyNow(asked, { tagId }, askedAt.current?.day ?? asked.day)),
        participation(asked.role ?? null, (role) => setRole(asked, role), !!asked.source && !asked.uid),
      ]}
    />
  );
  // The questions: keep the changes of the form; paste the repeats of an event.
  const leaveEl = leaving && form && (
    <Dialog title={`Keep the changes to “${form.title.trim() || kept?.title || 'this event'}”?`} onClose={() => setLeaving(null)}>
      <div className="actions">
        <button
          className="btn"
          onClick={() => {
            const { next, day } = leaving;
            setLeaving(null);
            setForm(next);
            openOn(day);
          }}
        >
          Discard changes
        </button>
        <button
          className="btn primary"
          autoFocus
          disabled={!form.title.trim()}
          onClick={() => {
            const { next, day } = leaving;
            setLeaving(null);
            void updateForm(next, day);
          }}
        >
          Update
        </button>
      </div>
    </Dialog>
  );
  const askPasteEl = askPaste && copied.value && (
    <PasteAsk
      onClose={() => setAskPaste(null)}
      onPick={(series) => {
        setAskPaste(null);
        pasteAt(askPaste.day, askPaste.at, series);
      }}
    />
  );
  // The menu of a free place of a day (right click): a new event there, or the copied one.
  const slotMenu = useMenuAt();
  const [slot, setSlot] = useState<{ day: string; min: number | null } | null>(null);
  const copy = useSignal(copied);
  const slotMenuEl = slotMenu.at && slot && (
    <RowMenu
      at={slotMenu.at}
      width={176}
      onClose={slotMenu.close}
      choices={[
        { icon: 'plus', label: 'New event', onPick: () => create(slot.day, slot.min ?? 9 * 60) },
        { icon: 'paste', label: 'Paste', key: copy ? 'Ctrl+V' : undefined, disabled: !copy, onPick: () => paste(slot.day, slot.min) },
        'sep',
        undoChoice(),
        redoChoice(),
      ]}
    />
  );
  // An event of a Google calendar in the panel: as it is now (its tag can change).
  const inForm = form?.source ? (events.find((e) => e.id === form.id) ?? form) : form;
  const formEl = inForm && (inForm.source ? <EventInfo ev={inForm} tags={tags} /> : <EventForm ev={inForm} occ={formDay ?? inForm.day} isNew={isNew} dirty={dirty} tags={tags} onChange={change} onMove={moveForm} onDelete={discard} onCreate={createForm} onUpdate={() => void updateForm()} />);

  if (mobile) {
    return (
      <div className="cal-phone">
        <div className="cal-phone-head">
          {/* Import from Teams: here since 1.48 in a narrow window of a PC; not on a phone (1.89). */}
          {!TOUCH_DEVICE && (
            <button className="icon-btn" aria-label="Import from Teams" title="Import from Teams: paste a screenshot of your week there" onClick={() => teamsAsk.set({ image: null })}>
              <Icon name="paste" />
            </button>
          )}
          <span className="grow" />
          <button className="btn primary" onClick={() => create(days.find((d) => d.isToday)?.day ?? start, 9 * 60)}>
            <Icon name="plus" size={15} />
            New event
          </button>
        </div>
        <div ref={calList} className="cal-list">
          {days.map((d) => {
            const list = eventsOn(shown, d.day);
            return (
              <section
                key={d.day}
                className={`cal-day${d.isToday ? ' today' : ''}`}
                {...slotMenu.bind}
                onContextMenu={(e) => {
                  if ((e.target as HTMLElement).closest('.ev-row')) return;
                  setSlot({ day: d.day, min: null });
                  slotMenu.bind.onContextMenu(e);
                }}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest('.ev-row')) return;
                  setSlot({ day: d.day, min: null });
                  slotMenu.bind.onPointerDown(e);
                }}
              >
                <h3>
                  {d.name} {d.date}
                </h3>
                {list.length === 0 && <p className="dim">Nothing booked</p>}
                {list.map((e) => (
                  <button key={e.id} className="ev-row" style={tagVar(tags, e.tagId)} data-role={e.role ?? undefined} {...bindMenu(e, d.day)} onClick={() => show(e, d.day)}>
                    <span className="ev-row-time">{e.start === null ? 'All day' : fmtTime(e.start)}</span>
                    <span className="ev-row-title">{e.title || 'New event'}</span>
                    {hasNotes(e, d.day) && <NotesMark />}
                    {e.repeat !== 'none' && <Icon name="repeat" size={13} />}
                  </button>
                ))}
              </section>
            );
          })}
        </div>
        {form && (
          <Dialog title={isNew ? 'New event' : form.source ? longDate(form.day) : 'Event'} onClose={() => show(null)}>
            {formEl}
          </Dialog>
        )}
        {menuEl}
        {slotMenuEl}
        {leaveEl}
        {askPasteEl}
        {importEl}
      </div>
    );
  }

  const allDay = allDayBars(days, shown);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  return (
    <div className={`calv${form ? '' : ' solo'}`}>
      <div ref={scroller} className="cal-grid panel">
        <div className="grid" style={{ '--hh': `${HOUR}px` } as CSSProperties}>
          <div className="grid-h" />
          {days.map((d) => (
            <div key={d.day} className={`grid-h${d.isToday ? ' today' : ''}`}>
              {d.name} {d.date}
            </div>
          ))}
          {allDay.rows > 0 && (
            <>
              <div className="grid-all grid-all-label">All day</div>
              <div className="grid-all grid-all-row" style={{ gridTemplateRows: `repeat(${allDay.rows}, 22px)` }}>
                {days.map((d, i) => (
                  <i key={d.day} className="grid-all-cell" style={{ gridColumn: i + 1, gridRow: `1 / ${allDay.rows + 1}` }} />
                ))}
                {allDay.bars.map(({ ev: e, key, from, to, row }) => (
                  <button
                    key={key}
                    className={`blk all${form?.id === e.id ? ' sel' : ''}`}
                    style={{ ...tagVar(tags, e.tagId), gridColumn: `${from + 1} / ${to + 2}`, gridRow: row + 1 }}
                    data-role={e.role ?? undefined}
                    title={e.title || 'New event'}
                    {...bindMenu(e, days[from].day)}
                    onClick={() => open(e, days[from].day)}
                  >
                    <span className="blk-title">{e.title || 'New event'}</span>
                    {dayWidth >= NOTES_WIDTH && hasNotes(e, days[from].day) && <NotesMark className="blk-notes" />}
                    {dayWidth >= FROM_WIDTH && <EventFrom ev={e} className="blk-from" />}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="grid-hours" style={{ height: 24 * HOUR }}>
            {Array.from({ length: 23 }, (_, k) => (
              <span key={k} style={{ top: (k + 1) * HOUR }}>
                {fmtTime((k + 1) * 60)}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const list = eventsOn(shown, d.day);
            const cols = layout(list);
            return (
              <div
                key={d.day}
                className={`grid-col${d.isToday ? ' today' : ''}`}
                data-day={d.day}
                style={{ height: 24 * HOUR }}
                onPointerDown={(e) => range(e, d.day)}
                onPointerMove={(e) => (hover.current = { day: d.day, min: slotAt(e.currentTarget, e.clientY) })}
                onPointerLeave={() => (hover.current = null)}
                onContextMenu={(e) => {
                  if (e.target !== e.currentTarget) return;
                  setSlot({ day: d.day, min: slotAt(e.currentTarget, e.clientY) });
                  slotMenu.bind.onContextMenu(e);
                }}
                onClick={(e) => {
                  if (dragged.current || e.target !== e.currentTarget) return;
                  const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                  create(d.day, Math.min(23 * 60, Math.max(0, Math.round(((y / hourOnScreen()) * 60 - 15) / 30) * 30)));
                }}
              >
                {list
                  .filter((e) => e.start !== null)
                  .map((e) => {
                    const a = e.start!;
                    const b = Math.max(e.end ?? a + 60, a + 10);
                    const c = cols.get(e.id) ?? { col: 0, cols: 1, span: 1 };
                    // As high as it lasts (a quarter of an hour is a slim block with small letters).
                    const h = Math.max(((b - a) / 60) * HOUR - 2, 9);
                    const wide = ((dayWidth - 2 * FREE) * c.span) / c.cols - 4;
                    const from = wide >= FROM_WIDTH;
                    const noted = wide >= NOTES_WIDTH && hasNotes(e, d.day);
                    const bound = bindMenu(e, d.day);
                    return (
                      <button
                        key={e.id}
                        className={`blk${form?.id === e.id ? ' sel' : ''}${moving?.id === e.id ? ' moving' : ''}${e.source ? '' : ' own'}${d.day < today || (d.isToday && b < nowMin) ? ' past' : ''}${h < 34 ? ' short' : ''}${h < 17 ? ' tiny' : ''}${from ? ' with-from' : ''}`}
                        data-role={e.role ?? undefined}
                        style={{ ...tagVar(tags, e.tagId), top: (a / 60) * HOUR + 1, height: h, left: `calc(${FREE}px + (100% - ${2 * FREE}px) * ${c.col / c.cols} + 2px)`, width: `calc((100% - ${2 * FREE}px) * ${c.span / c.cols} - 4px)` }}
                        title={`${e.title || 'New event'}, ${fmtTime(a)} to ${fmtTime(b)}`}
                        {...bound}
                        onPointerDown={(p) => {
                          bound.onPointerDown(p);
                          grab(p, e, d.day);
                        }}
                        onClick={() => !dragged.current && open(e, d.day)}
                      >
                        {/* Only the title, in as many lines as the block is high (the time is in the tip). */}
                        <span className="blk-title" style={{ WebkitLineClamp: Math.max(1, Math.floor((h - 2) / BLK_LINE)) }}>
                          {e.title || 'New event'}
                        </span>
                        {/* Its edges: the upper one for the start (1.36), the lower one for the end. */}
                        {!e.source && <i className="blk-size top" onPointerDown={(p) => resize(p, e, d.day, 'start')} />}
                        {!e.source && <i className="blk-size" onPointerDown={(p) => resize(p, e, d.day, 'end')} />}
                        {/* Where it came from, at the bottom right (no mark of its tag since 1.55: its colour is the tag). */}
                        {noted && <NotesMark className="blk-notes" />}
                        {from && <EventFrom ev={e} className="blk-from" />}
                      </button>
                    );
                  })}
                {d.isToday && <div className="now" style={{ top: (nowMin / 60) * HOUR }} />}
              </div>
            );
          })}
        </div>
      </div>
      {/* The panel at the right shows only while an event is in it (a new one, or one that was clicked). */}
      {form && (
        <div className="cal-side panel">
          <h3>{isNew ? 'New event' : longDate(formDay ?? form.day)}</h3>
          {formEl}
        </div>
      )}
      {menuEl}
      {slotMenuEl}
      {leaveEl}
      {askPasteEl}
      {importEl}
    </div>
  );
}
