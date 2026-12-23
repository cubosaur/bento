import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Icon } from '../../components/Icon';
import { RowMenu } from '../../components/ItemMenus';
import { Dialog } from '../../components/Panels';
import { PathName, TagChip, tagVar } from '../../components/TagPicker';
import { api, newId, type CalEvent } from '../../lib/api';
import { useMenuAt } from '../../lib/app';
import { addDays, daysBetween, fmtTime, fromIso, longDate, mondayOf, weekNumber } from '../../lib/dates';
import { startMarquee } from '../../lib/marquee';
import { participation, ROLES } from './roles';
import { toast } from '../../lib/signal';
import { useTags, useTagsOn } from '../../lib/tags';
import { guessTag, planImport, readTeams, ReadError, teamsAsk, type Dropped, type Found, type Kind, type View } from './teamsImport';
import { useEvents } from './events';

/* The import of meetings from a screenshot of the week of Teams (teamsImport.ts): what was
 * read, to look at and put right before the events are added. They are own events of Bento
 * after that: changed and deleted like any other. The same week pasted again (1.33) also moves
 * what moved in Teams and removes what is not in Teams any more (planImport). */

interface Row extends Found {
  tagId: string | null;
  /** Taken in or left out by hand (undefined: in, unless it is in the calendar already). */
  pick?: boolean;
}

const TAG_KEY = 'bento.teams.tag';

/** "23 – 28 November 2026", "30 November – 5 December 2026". */
function span(a: string, b: string): string {
  const x = fromIso(a);
  const y = fromIso(b);
  const month = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long' });
  if (a === b) return `${x.getDate()} ${month(x)} ${x.getFullYear()}`;
  const head = x.getFullYear() !== y.getFullYear() ? `${x.getDate()} ${month(x)} ${x.getFullYear()}` : x.getMonth() !== y.getMonth() ? `${x.getDate()} ${month(x)}` : `${x.getDate()}`;
  return `${head} – ${y.getDate()} ${month(y)} ${y.getFullYear()}`;
}
const same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const NO_VIEW: View = { cols: 0, from: 0, to: 0, allDay: false };

/** "Add 3 events", "Remove 1 event", "Add 4, move 1, remove 6". */
function changesLabel(add: number, move: number, remove: number): string {
  const parts: [number, string][] = ([[add, 'add'], [move, 'move'], [remove, 'remove']] as [number, string][]).filter(([n]) => n > 0);
  if (!parts.length) return 'Nothing to change';
  const text = parts.length === 1 ? `${parts[0][1]} ${parts[0][0]} ${parts[0][0] === 1 ? 'event' : 'events'}` : parts.map(([n, verb]) => `${verb} ${n}`).join(', ');
  return text[0].toUpperCase() + text.slice(1);
}

/** What a meeting is to the calendar, as its tip. */
const KIND_TIP: Record<Kind, string> = { new: '', there: 'Already in the calendar', move: 'Moved in Teams', dropped: 'Deleted in Bento before' };

export function TeamsImport({ image, near, onDone, onClose }: { image: Blob | null; near: string; onDone: (monday: string) => void; onClose: () => void }) {
  const tags = useTags();
  const tagsOn = useTagsOn();
  const [phase, setPhase] = useState<'wait' | 'read' | 'review' | 'error'>(image ? 'read' : 'wait');
  const [bar, setBar] = useState(0);
  const [error, setError] = useState('');
  const [first, setFirst] = useState(near);
  const [unsure, setUnsure] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [view, setView] = useState<View>(NO_VIEW);
  /** The meetings of Teams deleted in Bento this week, and whether they come back. */
  const [dropped, setDropped] = useState<Dropped[]>([]);
  const [revive, setRevive] = useState(false);
  /** Events not in Teams any more that stay (by hand). */
  const [keep, setKeep] = useState<string[]>([]);
  /** The tag of the meetings whose name says nothing: kept on this device (at first: Work, when there is one). */
  const [rest, setRest] = useState<string | null>(() => {
    try {
      const kept = localStorage.getItem(TAG_KEY);
      if (kept) return kept;
    } catch {
      /* none kept */
    }
    return null;
  });
  const restTag = tags.get(rest)?.id ?? tags.all.find((t) => t.name.trim().toLowerCase() === 'work')?.id ?? null;
  const { events, save, remove: removeEvent } = useEvents(first, addDays(first, 6));
  useEffect(() => {
    if (phase !== 'review') return;
    let gone = false;
    api.droppedEvents(first, addDays(first, 6)).then(
      (r) => !gone && setDropped(r.dropped),
      () => !gone && setDropped([]),
    );
    return () => {
      gone = true;
    };
  }, [first, phase]);

  // Read the screenshot (again, when another one is pasted).
  useEffect(() => {
    if (!image) return;
    let gone = false;
    setPhase('read');
    setBar(0.02);
    readTeams(image, near, (p) => !gone && setBar((b) => Math.max(b, p)))
      .then((r) => {
        if (gone) return;
        setFirst(r.first);
        setUnsure(r.unsure);
        setView(r.view);
        setKeep([]);
        setRows(r.found.map((f) => ({ ...f, tagId: guessTag(tags, f.title, f.place) })));
        setPhase('review');
      })
      .catch((err: unknown) => {
        if (gone) return;
        setError(err instanceof ReadError ? err.message : 'The screenshot could not be read.');
        setPhase('error');
      });
    return () => {
      gone = true;
    };
    // The tags as they are when it is read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, near]);

  const dayOf = (r: Row) => addDays(first, r.col);
  /** What each meeting is to the calendar, and the events of Teams that are not in it any more. */
  const plan = useMemo(() => planImport(rows, first, view, events, dropped), [rows, first, view, events, dropped]);
  const kindOf = (r: Row): Kind => plan.rows.get(r.key)?.kind ?? 'new';
  const taken = (r: Row) => r.pick ?? (kindOf(r) === 'new' || kindOf(r) === 'move' || (kindOf(r) === 'dropped' && revive));
  const gone = plan.gone.filter((e) => !keep.includes(e.id));
  const droppedRows = rows.filter((r) => kindOf(r) === 'dropped');
  /** A change of these meetings. A tag or a participation set by hand is for every meeting of
   *  their names in the list (a meeting that repeats), and Bento remembers it for the next import
   *  when they are added. */
  const change = (keys: string[], part: Partial<Row>) =>
    setRows((list) => {
      const shared: Partial<Row> = {};
      if ('tagId' in part) shared.tagId = part.tagId ?? null;
      if ('role' in part) shared.role = part.role ?? null;
      const names = Object.keys(shared).length ? new Set(list.filter((r) => keys.includes(r.key)).map((r) => same(r.title)).filter(Boolean)) : null;
      return list.map((r) => (keys.includes(r.key) ? { ...r, ...part } : names?.has(same(r.title)) ? { ...r, ...shared } : r));
    });
  const drop = (keys: string[]) => {
    setRows((list) => list.filter((r) => !keys.includes(r.key)));
    setPicked((p) => p.filter((k) => !keys.includes(k)));
  };
  const chosen = rows.filter(taken);

  /** The meetings picked together: a frame dragged over them, or Ctrl+click (as the tasks). */
  const [picked, setPicked] = useState<string[]>([]);
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  const hasPicked = picked.length > 0;
  // Delete takes the picked ones out of the list.
  useEffect(() => {
    if (!hasPicked) return;
    const key = (e: KeyboardEvent) => {
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || (e.target as HTMLElement).closest?.('input, textarea') || document.querySelector('[data-popover]')) return;
      e.preventDefault();
      drop(pickedRef.current);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [hasPicked]);

  const moves = chosen.filter((r) => kindOf(r) === 'move').length;
  const adds = chosen.length - moves;
  const apply = () => {
    for (const r of chosen) {
      const day = dayOf(r);
      const was = plan.rows.get(r.key)?.event;
      // Moved in Teams: the event keeps all it has in Bento (its tag, its participation, its title).
      if (kindOf(r) === 'move' && was) {
        save({ ...was, start: r.start, end: r.end });
        continue;
      }
      save({
        id: newId(),
        day,
        start: r.start,
        end: r.end,
        title: r.title.trim() || 'Meeting',
        // Only the title: "Microsoft Teams Meeting" and who set it up say nothing here.
        location: '',
        tagId: r.tagId ?? restTag,
        repeat: 'none',
        until: null,
        role: r.role,
        endDay: r.start === null && r.colEnd > r.col ? addDays(first, r.colEnd) : null,
        origin: 'teams',
      });
    }
    // Not in Teams any more.
    for (const e of gone) removeEvent(e.id);
    const done = [adds && `${adds} added`, moves && `${moves} moved`, gone.length && `${gone.length} removed`].filter(Boolean);
    toast(`From Teams: ${done.join(', ')}.`);
    onDone(mondayOf(first));
  };

  const pickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) teamsAsk.set({ image: file });
  };

  /** The meetings read and the events not in Teams any more, by day and time. */
  const byDay = new Map<number, ({ row: Row } | { event: CalEvent })[]>();
  for (const r of rows) byDay.set(r.col, [...(byDay.get(r.col) ?? []), { row: r }]);
  for (const e of plan.gone) {
    const col = daysBetween(first, e.day);
    byDay.set(col, [...(byDay.get(col) ?? []), { event: e }]);
  }
  const startOf = (x: { row: Row } | { event: CalEvent }) => ('row' in x ? x.row.start : x.event.start) ?? -1;
  for (const list of byDay.values()) list.sort((a, b) => startOf(a) - startOf(b));
  const days = [...byDay.entries()].sort((a, b) => a[0] - b[0]);
  const last = addDays(first, Math.max(0, view.cols - 1, ...rows.map((r) => r.colEnd)));

  return (
    <Dialog title="Import from Teams" wide onClose={onClose}>
      {phase === 'wait' && (
        <label className="new-card ti-drop">
          <Icon name="paste" size={20} />
          <span>Paste a screenshot of your week in Teams (Ctrl+V), or drop it here</span>
          <input type="file" accept="image/*" hidden onChange={pickFile} />
        </label>
      )}
      {phase === 'read' && (
        <div className="ti-wait" role="status" aria-label="Reading the screenshot">
          <div className="ti-bar">
            <i style={{ width: `${Math.round(bar * 100)}%` }} />
          </div>
        </div>
      )}
      {phase === 'error' && (
        <>
          <p>{error}</p>
          <div className="actions">
            <button className="btn" onClick={() => setPhase('wait')}>
              Another screenshot
            </button>
          </div>
        </>
      )}
      {phase === 'review' && (
        <>
          <div className="ti-week">
            <button className="icon-btn" aria-label="A week earlier" title="A week earlier" onClick={() => setFirst(addDays(first, -7))}>
              <Icon name="left" />
            </button>
            <b className={unsure ? 'ti-unsure' : undefined} title={unsure ? 'The days of the screenshot could not all be read: is this the right week?' : ''}>
              <span className="week-no">Week {weekNumber(mondayOf(first))}</span> · {span(first, last)}
            </b>
            <button className="icon-btn" aria-label="A week later" title="A week later" onClick={() => setFirst(addDays(first, 7))}>
              <Icon name="right" />
            </button>
          </div>
          {days.length === 0 ? (
            <p className="dim">No meetings found in this screenshot.</p>
          ) : (
            <div
              className="dialog-scroll ti-list"
              onPointerDown={(e) => startMarquee(e, picked, setPicked, '.ti-row[data-id]')}
              onClick={(e) => {
                // A click beside the meetings lets the picked ones go (not a click in a menu: it
                // is drawn at the end of the page, but its clicks come by here).
                if (!(e.target as HTMLElement).closest('.ti-row, [data-popover]')) setPicked([]);
              }}
            >
              {days.map(([col, list]) => (
                <section key={col} className="ti-day">
                  <h4>{longDate(addDays(first, col))}</h4>
                  {list.map((x) =>
                    'event' in x ? (
                      <GoneRow key={x.event.id} event={x.event} removing={!keep.includes(x.event.id)} onKeep={(on) => setKeep((k) => (on ? [...k, x.event.id] : k.filter((id) => id !== x.event.id)))} />
                    ) : (
                      <FoundRow
                        key={x.row.key}
                        row={x.row}
                        first={first}
                        restTag={restTag}
                        on={taken(x.row)}
                        kind={kindOf(x.row)}
                        was={plan.rows.get(x.row.key)?.event}
                        picked={picked.includes(x.row.key)}
                        group={picked.includes(x.row.key) && picked.length > 1 ? rows.filter((r) => picked.includes(r.key)) : [x.row]}
                        taken={taken}
                        onChange={change}
                        onDelete={drop}
                        onPick={(how) => setPicked(how === 'toggle' ? (picked.includes(x.row.key) ? picked.filter((k) => k !== x.row.key) : [...picked, x.row.key]) : [])}
                      />
                    ),
                  )}
                </section>
              ))}
            </div>
          )}
          <div className="ti-foot">
            {/* (Not while tags are off: the Tags plugin.) */}
            <span className="ti-rest" hidden={!tagsOn} title="The tag of the meetings whose name has no tag in it">
              <Icon name="tag" size={15} />
              <TagChip
                tagId={restTag}
                placeholder="Tag"
                onPick={(id) => {
                  setRest(id);
                  try {
                    if (id) localStorage.setItem(TAG_KEY, id);
                    else localStorage.removeItem(TAG_KEY);
                  } catch {
                    /* kept until the page closes */
                  }
                }}
              />
            </span>
            {/* Meetings deleted in Bento before stay deleted, unless they are asked back (all here, or one by its menu). */}
            {droppedRows.length > 0 && (
              <button
                className={`btn ti-revive${revive ? ' on' : ''}`}
                aria-pressed={revive}
                title={droppedRows.map((r) => r.title).join(', ')}
                onClick={() => {
                  setRevive(!revive);
                  change(
                    droppedRows.map((r) => r.key),
                    { pick: undefined },
                  );
                }}
              >
                <Icon name="restore" size={15} />
                {droppedRows.length === 1 ? 'Bring back 1 deleted' : `Bring back ${droppedRows.length} deleted`}
              </button>
            )}
            <span className="grow" />
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn primary" disabled={!chosen.length && !gone.length} onClick={apply}>
              {changesLabel(adds, moves, gone.length)}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** A meeting that was read: its time, its name (one click to change it), how you take part and
 *  its whole tag. Right-click: its tag, delete it from the list, participation; for all the
 *  meetings that are picked with it (`group`). Ctrl+click picks it. */
function FoundRow({ row, first, restTag, on, kind, was, picked, group, taken, onChange, onDelete, onPick }: {
  row: Row;
  first: string;
  restTag: string | null;
  on: boolean;
  kind: Kind;
  /** The event it is in the calendar (there, move). */
  was?: CalEvent;
  picked: boolean;
  group: Row[];
  taken: (r: Row) => boolean;
  onChange: (keys: string[], part: Partial<Row>) => void;
  onDelete: (keys: string[]) => void;
  onPick: (how: 'toggle' | 'none') => void;
}) {
  const tags = useTags();
  const tagsOn = useTagsOn();
  const menu = useMenuAt();
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) field.current?.select();
  }, [editing]);
  const tagId = row.tagId ?? restTag;
  const role = ROLES.find((r) => r.id === row.role);
  const when = row.start === null ? (row.colEnd > row.col ? `All day, to ${longDate(addDays(first, row.colEnd)).split(',')[0]}` : 'All day') : `${fmtTime(row.start)}–${fmtTime(row.end ?? row.start + 30)}`;
  const keys = group.map((r) => r.key);
  const many = group.length > 1;
  const groupTag = group.every((r) => (r.tagId ?? restTag) === tagId) ? tagId : undefined;
  const groupRole = group.every((r) => (r.role ?? null) === (row.role ?? null)) ? (row.role ?? null) : undefined;
  return (
    <div
      className={`ti-row${on ? '' : ' off'}${picked ? ' picked' : ''}`}
      style={tagVar(tags, tagId)}
      data-id={row.key}
      data-role={row.role ?? undefined}
      title={kind === 'move' && was ? `Moved in Teams, from ${fmtTime(was.start ?? 0)}–${fmtTime(was.end ?? (was.start ?? 0) + 30)}` : KIND_TIP[kind] || undefined}
      {...menu.bind}
      onClick={(e) => {
        if (editing || (e.target as HTMLElement).closest('[data-popover]')) return;
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          onPick('toggle');
          return;
        }
        onPick('none');
        setEditing(true);
      }}
    >
      <span className="ti-time">
        {kind === 'move' && on && was?.start != null && <s className="ti-was">{fmtTime(was.start)}</s>}
        {when}
      </span>
      {editing ? (
        <input
          ref={field}
          className="field ti-title-field"
          value={row.title}
          maxLength={200}
          aria-label="Title"
          onChange={(e) => onChange([row.key], { title: e.target.value })}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setEditing(false);
            }
          }}
        />
      ) : (
        <span className="ti-title">{row.title || <i className="dim">No title</i>}</span>
      )}
      {tags.get(tagId) && (
        <span className="ti-path">
          <PathName tree={tags} id={tagId!} />
        </span>
      )}
      {/* Small, after the whole tag. */}
      {role && (
        <span className="ti-role" title={role.label}>
          <Icon name={role.icon} size={9} />
        </span>
      )}
      {/* Not added: in the calendar already (a tick), or deleted in Bento before (a bin). */}
      <span className="ti-state">{!on && (kind === 'there' || kind === 'dropped') && <Icon name={kind === 'there' ? 'check' : 'trash'} size={13} />}</span>
      {menu.at && (
        <RowMenu
          at={menu.at}
          width={196}
          onClose={menu.close}
          choices={[
            group.some((r) => !taken(r)) && { icon: 'plus', label: kind === 'move' && !many ? 'Move it' : many ? 'Add them' : 'Add it', onPick: () => onChange(keys, { pick: true }) },
            kind === 'move' && on && !many && { icon: 'clock', label: 'Keep the old time', onPick: () => onChange(keys, { pick: false }) },
            !many && { icon: 'pen', label: 'Rename', onPick: () => setEditing(true) },
            // Its list opens in the same menu, with a way back (1.39).
            tagsOn && {
              icon: 'tag',
              label: 'Tag',
              key: groupTag === undefined ? 'Mixed' : groupTag ? <PathName tree={tags} id={groupTag} /> : undefined,
              tags: { current: groupTag ?? null, onPick: (id) => onChange(keys, { tagId: id }) },
            },
            { icon: 'trash', label: many ? `Delete ${group.length}` : 'Delete', danger: true, onPick: () => onDelete(keys) },
            'sep',
            participation(groupRole, (role) => onChange(keys, { role })),
          ]}
        />
      )}
    </div>
  );
}

/** An event from Teams that is not in the screenshot any more: it is removed, unless kept (its menu). */
function GoneRow({ event, removing, onKeep }: { event: CalEvent; removing: boolean; onKeep: (on: boolean) => void }) {
  const tags = useTags();
  const menu = useMenuAt();
  const when = event.start === null ? 'All day' : `${fmtTime(event.start)}–${fmtTime(event.end ?? event.start + 30)}`;
  return (
    <div
      className={`ti-row gone${removing ? '' : ' kept'}`}
      style={tagVar(tags, event.tagId)}
      data-role={event.role ?? undefined}
      title={removing ? 'Not in Teams any more: it will be removed' : 'Not in Teams any more: it stays'}
      {...menu.bind}
    >
      <span className="ti-time">{when}</span>
      <span className="ti-title">{event.title}</span>
      {tags.get(event.tagId) && (
        <span className="ti-path">
          <PathName tree={tags} id={event.tagId!} />
        </span>
      )}
      <span className="ti-state" aria-label={removing ? 'Removed' : 'Kept'}>
        <Icon name={removing ? 'minus' : 'check'} size={13} />
      </span>
      {menu.at && (
        <RowMenu
          at={menu.at}
          width={176}
          onClose={menu.close}
          choices={[removing ? { icon: 'restore', label: 'Keep it', onPick: () => onKeep(true) } : { icon: 'trash', label: 'Remove it', danger: true, onPick: () => onKeep(false) }]}
        />
      )}
    </div>
  );
}
