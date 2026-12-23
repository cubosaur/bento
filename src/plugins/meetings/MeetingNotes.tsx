import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DatePick } from '../../components/DateField';
import { Icon } from '../../components/Icon';
import { Floating, RowMenu } from '../../components/ItemMenus';
import { TagChip, tagPath, tagVar } from '../../components/TagPicker';
import type { CalEvent, Note } from '../../lib/api';
import { pinToday, TOUCH_DEVICE, useMenuAt } from '../../lib/app';
import { addDays, DAY_SHORT, fmtTime, fromIso, longDate, mondayOf, monthName, monthYear, todayIso, weekdayOf } from '../../lib/dates';
import { meetingOf, noteIsFor, type MeetingRef } from '../../lib/meetings';
import { usePicked } from '../../lib/marquee';
import { useNotes } from '../../lib/notes';
import { useService, type PageProps } from '../../lib/plugins';
import { toast, useSignal } from '../../lib/signal';
import { useTagsOn } from '../../lib/tags';
import { undoChoice } from '../../lib/undo';
import { asked, group, GROUPS, setGroup } from './asked';
import { BulletField } from './BulletField';
import { inPage } from '../../lib/zoom';

const KIND = 'meeting';

/** The meeting cards that are minimized, kept on this device. */
const FOLDED_KEY = 'bento.notes.folded';

/** The newest day first; in a day the latest meeting first, a note without a time before them
 *  (a note that was just made stands at the top). */
const newestFirst = (a: Note, b: Note) => b.day.localeCompare(a.day) || (b.start ?? 1e4) - (a.start ?? 1e4);

/** The words that are picked in the notes of a meeting, a line for each point they reach into;
 *  and the field they are in. */
function pickedLines(): { lines: string[]; field: Element | null } {
  const s = window.getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return { lines: [], field: null };
  const at = s.getRangeAt(0).commonAncestorContainer;
  const field = (at instanceof Element ? at : at.parentElement)?.closest('.note-points') ?? null;
  if (!field) return { lines: [], field: null };
  const lines = s
    .toString()
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return { lines, field };
}

/** "Tue 8 Dec" (with the year when it is not this one). */
function dayText(day: string): string {
  const d = fromIso(day);
  return `${DAY_SHORT[weekdayOf(day)]} ${d.getDate()} ${monthName(day).slice(0, 3)}${d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}

/** The day of a note and the time of its meeting, at the end of its title:
 *  a click opens the month to pick another day. `short`: in the
 *  row of its day (by week), only the time. */
function When({ note, short, onDay }: { note: Note; short: boolean; onDay: (day: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const time = note.start != null ? fmtTime(note.start) : '';
  const date = dayText(note.day);
  return (
    <>
      <button ref={ref} type="button" className="note-when" aria-haspopup="dialog" aria-expanded={open} aria-label={`Date: ${longDate(note.day)}`} title="Change the date" onClick={() => setOpen(!open)}>
        {short ? time || date : time ? `${date} · ${time}` : date}
      </button>
      {open && ref.current && (
        <Floating anchor={ref.current} width={252} className="date-pop" onClose={() => setOpen(false)}>
          <DatePick
            value={note.day}
            onPick={(day) => {
              setOpen(false);
              if (day !== note.day) onDay(day);
            }}
          />
        </Floating>
      )}
    </>
  );
}

/** Words are picked in the notes of a meeting: a small button at them makes a task of today of
 *  each picked line. On a PC it stands over the words; on a
 *  phone under them, where the bar of Android (Copy, Paste) is not. A right click on the words
 *  has the same in the menu of the note. */
function SelectionBar({ onAdd }: { onAdd: (noteId: string, lines: string[]) => void }) {
  const [bar, setBar] = useState<{ x: number; y: number; noteId: string; lines: string[] } | null>(null);
  useEffect(() => {
    /** The button of a mouse is down: the words are still being picked. */
    let down = false;
    const read = () => {
      const { lines, field } = pickedLines();
      const noteId = field?.closest<HTMLElement>('[data-note]')?.dataset.note;
      const s = window.getSelection();
      if (down || !lines.length || !noteId || !s?.rangeCount) return setBar(null);
      const r = s.getRangeAt(0).getBoundingClientRect();
      const y = TOUCH_DEVICE ? r.bottom + 30 : r.top >= 52 ? r.top - 40 : r.bottom + 8;
      setBar({ x: Math.max(76, Math.min(window.innerWidth - 76, r.left + r.width / 2)), y: Math.min(y, window.innerHeight - 44), noteId, lines });
    };
    const press = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || (e.target as Element).closest?.('.sel-bar')) return;
      down = true;
      setBar(null);
    };
    const lift = (e: PointerEvent) => {
      down = false;
      // (A right click opens the menu of the note, which has the same choice: not both.)
      if (e.button !== 2) window.setTimeout(read, 0);
    };
    document.addEventListener('selectionchange', read);
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('pointerup', lift, true);
    document.addEventListener('pointercancel', lift, true);
    window.addEventListener('scroll', read, true);
    window.addEventListener('resize', read);
    return () => {
      document.removeEventListener('selectionchange', read);
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('pointerup', lift, true);
      document.removeEventListener('pointercancel', lift, true);
      window.removeEventListener('scroll', read, true);
      window.removeEventListener('resize', read);
    };
  }, []);
  if (!bar) return null;
  return createPortal(
    <div className="sel-bar panel" style={{ left: inPage(bar.x), top: inPage(bar.y) }}>
      {/* (The press keeps the picked words and the caret.) */}
      <button type="button" className="sel-bar-btn" onPointerDown={(e) => e.preventDefault()} onClick={() => onAdd(bar.noteId, bar.lines)}>
        <Icon name="plus" size={14} />
        Add to today
      </button>
    </div>,
    document.body,
  );
}

/** The meetings of the calendar, where a plugin has them (lib/plugins.tsx: 'calendar.events'):
 *  the events of a day, read for the week that shows. Null: no calendar. */
function useCalendar(start: string, on: boolean): ((day: string) => CalEvent[]) | null {
  const cal = useService('calendar.events');
  const [, again] = useState(0);
  useEffect(() => {
    if (!cal || !on) return;
    const bump = () => again((n) => n + 1);
    void cal.fresh(start).then(bump);
    return cal.watch(bump);
  }, [cal, start, on]);
  return cal && on ? cal.on : null;
}

/** The page Meeting notes:
 *  cards with a title, a day, a tag and points, under a line for
 *  each month, each tag or each meeting; or one week, a row for each day, with the meetings of
 *  the calendar that have no notes yet as dashed rows. A filter by tag over all of them. */
export function MeetingNotes({ start, setStart }: PageProps) {
  const list = useNotes(KIND);
  const { tags, notes, error, loading, setFresh, change, editFocus, editBlur, within, filter, setFilter } = list;
  const tagsOn = useTagsOn();
  const grouping = useSignal(group);
  const weekly = grouping === 'week';
  const eventsOn = useCalendar(start, weekly);
  /** Words of a note become tasks of today, where a plugin has tasks (lib/plugins.tsx). */
  const addTask = useService('tasks.add');
  /** The menu of a note (a right click on its card, or a finger held on it), the note it is for,
   *  and the lines that were picked in its notes when it opened. */
  const menu = useMenuAt();
  const menuNote = useRef<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  /** The note whose points get the caret (its notes were asked for from a meeting). */
  const [focusId, setFocusId] = useState<string | null>(null);
  /** The note whose title gets the caret (New meeting note). */
  const [titleId, setTitleId] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const today = todayIso();

  /** The meeting cards that are minimized on this device: only the title and the day show. */
  const [folded, setFolded] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const keepFolded = (next: Set<string>) => {
    setFolded(next);
    // Only the notes that are still there are kept.
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify([...next].filter((n) => notes.some((note) => note.id === n))));
    } catch {
      // Not kept: the cards stay so until the page is loaded again.
    }
  };
  const foldAll = (ids: string[], on: boolean) => {
    const next = new Set(folded);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    keepFolded(next);
  };

  /** The notes of a meeting: the ones there are, else a new note with its name, day, time and
   *  tag. Its points get the caret; by week, the week of the meeting shows. */
  const openFor = (m: MeetingRef) => {
    const found = notes.find((n) => noteIsFor(n, m));
    const note = found ?? list.add({ day: m.day, title: m.title, tagId: m.tagId, eventId: m.key, start: m.start });
    // (It shows also when the filter would hide it.)
    if (found) setFresh(found.id);
    if (folded.has(note.id)) foldAll([note.id], false);
    setFocusId(note.id);
    if (group.value === 'week' && mondayOf(m.day) !== start) setStart(mondayOf(m.day));
  };

  // "Add meeting notes" on another page (asked.ts): open immediately if already here, else wait
  // for the server list so a note added on another device does not get duplicated.
  const wanted = useSignal(asked);
  useEffect(() => {
    if (!wanted || loading || error) return;
    if (!list.synced && !notes.some((n) => noteIsFor(n, wanted))) return;
    asked.set(null);
    openFor(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, loading, error, list.synced]);

  // By week: today at the top of the days, as on the other pages of a week.
  useEffect(() => {
    // (Not when the notes of a meeting were asked for: they show, on whatever day they are.)
    if (!weekly || !box.current || start !== mondayOf(today) || wanted) return;
    return pinToday(box.current, '.mn-day', '.mn-day.today');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekly, start, today]);

  /** Each line becomes a task of today, with the tag of the note. */
  const toTasks = (noteId: string, lines: string[]) => {
    const note = list.noteOf(noteId);
    if (!note || !addTask || !lines.length) return;
    for (const line of lines) addTask(todayIso(), line.slice(0, 2000), note.tagId);
    toast(lines.length === 1 ? 'Added to today' : `${lines.length} tasks added to today`);
  };

  const shown = list.visible(focusId ?? undefined).slice().sort(newestFirst);
  const askedNote = menu.at ? notes.find((n) => n.id === menuNote.current) : undefined;

  /** The notes that are picked together (lib/marquee.ts: a frame dragged over the cards, or a
   *  click with Ctrl or Shift, as the tasks of a day): the menu of one of them and the Delete key
   *  are then for all of them. A drag from a title that does not have the caret is a frame too;
   *  in the points of a note a drag picks words, as before (Add to today). */
  const removeAll = (ids: string[]) => {
    for (const id of ids) list.remove(id);
    toast(ids.length === 1 ? 'Deleted 1 note.' : `Deleted ${ids.length} notes.`);
  };
  const sel = usePicked({ rows: '.note[data-note]', key: 'note', soft: '.note-title', all: shown.map((n) => n.id), onDelete: removeAll });
  /** The notes the menu is for: the one it opened on, or all that are picked with it. */
  const chosen = askedNote ? sel.group(askedNote.id).map((id) => list.noteOf(id)).filter((n): n is Note => !!n) : [];
  const many = chosen.length > 1;
  const groupIds = chosen.map((n) => n.id);
  const sameTag = chosen.every((n) => n.tagId === chosen[0]?.tagId);

  const card = (note: Note, i: number) => {
    const small = folded.has(note.id);
    return (
      <article
        key={note.id}
        className={`note panel mnote${small ? ' folded' : ''}${sel.has(note.id) ? ' picked' : ''}`}
        data-note={note.id}
        style={{ ...tagVar(tags, note.tagId), '--i': Math.min(i, 12) } as CSSProperties}
        {...menu.bind}
        onContextMenu={(e) => {
          menuNote.current = note.id;
          // The words picked in its notes: "Add to today" is for them.
          const got = pickedLines();
          setPicked(got.field && e.currentTarget.contains(got.field) ? got.lines : []);
          menu.bind.onContextMenu(e);
        }}
        onPointerDown={(e) => {
          menuNote.current = note.id;
          setPicked([]);
          menu.bind.onPointerDown(e);
        }}
        // With Ctrl or Shift, a click picks the note, or lets it go.
        onMouseDown={sel.hold}
        onClickCapture={(e) => {
          if (!sel.click(e, note.id)) menu.bind.onClickCapture(e);
        }}
        onFocus={(e) => editFocus(note, e.target)}
        onBlur={(e) => {
          editBlur(note, e.currentTarget, e.relatedTarget);
          if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) return;
          if (focusId === note.id) setFocusId(null);
          if (titleId === note.id) setTitleId(null);
        }}
      >
        <div className="note-head">
          <input className="note-title" placeholder="Meeting" value={note.title} maxLength={200} aria-label="Title" autoFocus={note.id === titleId} onChange={(e) => change(note, { title: e.target.value })} onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.currentTarget.blur()} />
          <When note={note} short={weekly} onDay={(day) => change(note, { day }, true)} />
          <button className="icon-btn note-fold" aria-expanded={!small} aria-label={small ? 'Show the whole note' : 'Minimize the note'} title={small ? 'Show the whole note' : 'Minimize'} onClick={() => foldAll([note.id], !small)}>
            <Icon name="down" size={16} />
          </button>
        </div>
        {!small && tagsOn && (
          <div className="note-meta">
            <TagChip tagId={note.tagId} onPick={(id) => change(note, { tagId: id }, true)} placeholder="Tag" />
          </div>
        )}
        {!small && <BulletField value={note.body} placeholder="What was said, what was agreed, who does what…" label="Notes" focus={focusId === note.id} onChange={(body) => change(note, { body })} />}
      </article>
    );
  };

  /** The notes under a line for each month, tag or meeting. */
  const sections = (): { key: string; head: ReactNode; count?: number; notes: Note[] }[] => {
    const by = new Map<string, Note[]>();
    const put = (key: string, n: Note) => by.set(key, [...(by.get(key) ?? []), n]);
    if (grouping === 'tag') {
      for (const n of shown) put(tags.get(n.tagId)?.id ?? '', n);
      // In the order of the Tags page; the notes without a tag last.
      const out = tags
        .flat()
        .filter(({ tag }) => by.has(tag.id))
        .map(({ tag }) => ({ key: tag.id, head: tagPath(tags, tag.id), count: by.get(tag.id)!.length, notes: by.get(tag.id)! }));
      const none = by.get('');
      return none ? [...out, { key: '', head: 'No tag', count: none.length, notes: none }] : out;
    }
    if (grouping === 'meeting') {
      // By its name; the meeting with the newest note first.
      for (const n of shown) put(n.title.trim().toLowerCase(), n);
      return [...by].map(([key, group]) => ({ key, head: group[0].title.trim() || 'No title', count: group.length, notes: group }));
    }
    for (const n of shown) put(monthYear(n.day), n);
    return [...by].map(([key, group]) => ({ key, head: key, notes: group }));
  };

  /** One week: a row for each day, its notes in the order of the meetings; a meeting of the
   *  calendar without notes is a dashed row that starts them. */
  const week = () =>
    Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((day, i) => {
      const dayNotes = shown.filter((n) => n.day === day);
      // (All-day events are no meetings to take notes of.)
      const open = (eventsOn?.(day) ?? []).filter((e) => e.start !== null && (!within || within.has(tags.get(e.tagId)?.id ?? '')) && !notes.some((n) => noteIsFor(n, meetingOf(e, day))));
      const rows = [...dayNotes.map((n) => ({ at: n.start ?? 1e4, n, e: null as CalEvent | null })), ...open.map((e) => ({ at: e.start ?? 0, n: null as Note | null, e }))].sort((a, b) => a.at - b.at);
      return (
        <section key={day} className={`mn-day${day === today ? ' today' : ''}`}>
          <h3 className="mn-dlab">
            <span className="mn-dname">{DAY_SHORT[i].toUpperCase()}</span>
            <span className="mn-dnum">{fromIso(day).getDate()}</span>
          </h3>
          <div className="mn-dbody">
            {rows.map(({ n, e }, k) =>
              n ? (
                card(n, k)
              ) : (
                <button key={e!.id} type="button" className={`mn-ghost${day > today ? ' later' : ''}`} style={tagVar(tags, e!.tagId)} data-role={e!.role ?? undefined} onClick={() => openFor(meetingOf(e!, day))}>
                  <span className="mn-ghost-time">{fmtTime(e!.start!)}</span>
                  <i className="tag-dot" />
                  <span className="mn-ghost-title">{e!.title}</span>
                  <span className="mn-ghost-add">
                    <Icon name="plus" size={14} />
                    <span>Add meeting notes</span>
                  </span>
                </button>
              ),
            )}
            {rows.length === 0 && <span className="mn-none">{eventsOn ? 'No meetings' : 'No notes'}</span>}
          </div>
        </section>
      );
    });

  return (
    <div className="listv" ref={box} onPointerDown={sel.frame}>
      <div className="listv-in">
        {/* A new note starts from a dashed card, as a category does on the Tags page. By week it
            is a note of the week that shows (today, or its Monday). */}
        <div className="listv-head">
          <button className="new-card" onClick={() => setTitleId(list.add(weekly && mondayOf(today) !== start ? { day: start } : {}).id)}>
            <Icon name="plus" size={20} />
            <span>New meeting note</span>
          </button>
        </div>
        {!error && (
          <div className="listv-tools">
            <TagChip tagId={filter?.id ?? null} onPick={setFilter} placeholder="Filter by tag" clearLabel="Clear filter" />
            {filter && (
              <button className="btn" onClick={() => setFilter(null)}>
                <Icon name="close" size={13} />
                Clear filter
              </button>
            )}
            <span className="grow" />
            <div className="seg small" role="group" aria-label="Group the meeting notes">
              {GROUPS.map((g) => (
                <button key={g.id} className={grouping === g.id ? 'active' : ''} aria-pressed={grouping === g.id} title={g.tip} onClick={() => setGroup(g.id)}>
                  {g.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && <div className="empty-state panel">{error}</div>}
        {weekly ? (
          !error && <div className="mn-week">{week()}</div>
        ) : (
          <>
            {!error && !loading && notes.length === 0 && (
              <div className="empty-state panel">
                <Icon name="meeting" size={26} />
                <p>No meeting notes yet.</p>
              </div>
            )}
            {!error && within && notes.length > 0 && shown.length === 0 && (
              <div className="empty-state panel">
                <p>No meeting notes with this tag.</p>
              </div>
            )}
            {sections().map((s) => (
              <section key={s.key} className="mn-group">
                <h3 className="month-h">
                  {s.head}
                  {s.count !== undefined && <small>{s.count}</small>}
                </h3>
                {s.notes.map(card)}
              </section>
            ))}
          </>
        )}
      </div>
      {addTask && <SelectionBar onAdd={toTasks} />}
      {/* What can be done with a note is in its menu: no buttons on the card. */}
      {menu.at && askedNote && (
        <RowMenu
          at={menu.at}
          width={200}
          onClose={menu.close}
          title={many ? `${chosen.length} notes` : undefined}
          choices={
            many
              ? [
                  // Several notes are picked: a choice is for all of them.
                  undoChoice(),
                  'sep',
                  tagsOn && { icon: 'tag', label: 'Tag', key: sameTag && tags.get(chosen[0].tagId) ? tagPath(tags, chosen[0].tagId!) : undefined, tags: { current: sameTag ? chosen[0].tagId : null, onPick: (id: string | null) => chosen.forEach((n) => change(n, { tagId: id }, true)) } },
                  tagsOn && 'sep',
                  { icon: 'foldAll', label: 'Collapse', disabled: groupIds.every((id) => folded.has(id)), onPick: () => foldAll(groupIds, true) },
                  { icon: 'unfoldAll', label: 'Expand', disabled: !groupIds.some((id) => folded.has(id)), onPick: () => foldAll(groupIds, false) },
                  'sep',
                  { icon: 'trash', label: 'Delete', danger: true, onPick: () => removeAll(groupIds) },
                ]
              : [
                  undoChoice(),
                  'sep',
                  !!addTask && picked.length > 0 && { icon: 'plus', label: 'Add to today', onPick: () => toTasks(askedNote.id, picked) },
                  !!addTask && picked.length > 0 && 'sep',
                  { icon: 'foldAll', label: 'Collapse all', disabled: shown.every((n) => folded.has(n.id)), onPick: () => foldAll(shown.map((n) => n.id), true) },
                  { icon: 'unfoldAll', label: 'Expand all', disabled: !shown.some((n) => folded.has(n.id)), onPick: () => foldAll(shown.map((n) => n.id), false) },
                  'sep',
                  { icon: 'trash', label: 'Delete', danger: true, onPick: () => list.remove(askedNote.id) },
                ]
          }
        />
      )}
    </div>
  );
}
