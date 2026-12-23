import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject, type TextareaHTMLAttributes } from 'react';
import { WeeklyNotes } from './WeeklyNotes';
import { Icon } from '../../components/Icon';
import { TagMark, tagVar } from '../../components/TagPicker';
import type { Item, Tag } from '../../lib/api';
import { noClick, pinToday } from '../../lib/app';
import { addDays, DAY_NAMES, fromIso, monthYear, todayIso } from '../../lib/dates';
import { newNoteWaits } from './weekNotes';
import { startItemDrag } from './dragItems';
import { ItemMenu } from './ItemMenu';
import { pickedAlone, startMarquee } from '../../lib/marquee';
import { pageShown, Slot, type PageProps } from '../../lib/plugins';
import { describe } from './repeat';
import { toast } from '../../lib/signal';
import { suggestTag } from '../../lib/tagMemory';
import { toggleFold, unfold, useFolded } from './taskFold';
import { findTagByName, useTags, type TagTree } from '../../lib/tags';
import { useWeek, type Week } from './useWeek';

/** "#gym" in the text of an item, or "(gym)" when it is the name of a tag: the item gets that
 *  tag, and the word leaves the text. */
function takeTag(text: string, tags: Tag[]): { text: string; tagId: string | null } {
  let tagId: string | null = null;
  let out = text.replace(/(^|\s)#([\p{L}\d_-]{1,40})/gu, (all, space: string, name: string) => {
    const tag = findTagByName(tags, name);
    if (!tag) return all;
    tagId = tag.id;
    return space;
  });
  out = out.replace(/\s*\(([^()]{1,40})\)/g, (all, name: string) => {
    const tag = tags.find((t) => t.name.toLowerCase() === name.trim().toLowerCase());
    if (!tag || tagId) return all;
    tagId = tag.id;
    return '';
  });
  return { text: out.replace(/\s{2,}/g, ' ').trim(), tagId };
}

/** A finger held this long on a task opens its menu. */
const HOLD_MS = 480;

/** Where in the text of `el` (one text node: the text of a task) a click at x, y fell, or null. */
function offsetAt(el: HTMLElement, x: number, y: number): number | null {
  const doc = document as unknown as {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let node: Node | undefined;
  let offset = 0;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    node = p?.offsetNode;
    offset = p?.offset ?? 0;
  } else {
    const r = doc.caretRangeFromPoint?.(x, y);
    node = r?.startContainer;
    offset = r?.startOffset ?? 0;
  }
  return node && node.nodeType === Node.TEXT_NODE && el.contains(node) ? offset : null;
}

/** The field of the text of a task: it wraps its lines where
 *  the text of the task wraps them (`.item-text` keeps room at its right for the frame) and
 *  grows with them, so a long task keeps all its lines while it is changed and nothing moves.
 *  One line of text still: Enter is `onEnter` (the next task), and a line break that is pasted
 *  is a space. */
function TaskField({ onText, onEnter, onKeyDown, fieldRef, ...rest }: { value: string; onText: (text: string) => void; onEnter: () => void; fieldRef?: RefObject<HTMLTextAreaElement | null> } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>) {
  const own = useRef<HTMLTextAreaElement>(null);
  const box = fieldRef ?? own;
  const fit = () => {
    const el = box.current;
    if (!el) return;
    // (No border: its frame is a shadow, so the height is the lines and the padding.)
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit, [rest.value]);
  // The day gets narrower or wider (the window, the line to the weekly notes): the lines change.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let width = el.clientWidth;
    const watch = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <textarea
      ref={box}
      className="item-edit"
      rows={1}
      maxLength={2000}
      enterKeyHint="done"
      {...rest}
      onChange={(e) => {
        // A keyboard of a phone that sends no Enter key: its line break is the Enter.
        if ((e.nativeEvent as InputEvent).inputType === 'insertLineBreak') onEnter();
        else onText(e.target.value.replace(/\s*[\r\n]+\s*/g, ' '));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onEnter();
        } else onKeyDown?.(e);
      }}
    />
  );
}

/** The tasks that are picked together: a frame dragged over them (lib/marquee.ts), or a click
 *  with Ctrl or Shift. A choice of the menu, a drag by the handle, a tick and the Delete key are
 *  then for all of them. */
interface Picked {
  ids: Set<string>;
  set: (ids: string[]) => void;
}

/** The tag of a new task: the one typed with it ("#gym"), the one picked in the Add line, or the
 *  tag that tasks with its name had before (lib/tagMemory.ts). */
const tagFor = (text: string, typed: string | null, tags: TagTree) => typed ?? suggestTag(text, (id) => !!tags.get(id));

function ItemRow({ item, week, tags, picked, child, fold, onNext }: { item: Item; week: Week; tags: TagTree; picked: Picked; child?: boolean; fold?: { open: boolean; count: number }; onNext: (item: Item) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const input = useRef<HTMLTextAreaElement>(null);
  /** Where the caret goes when the field opens: where the text was clicked, else at its end. */
  const caret = useRef<number | null>(null);
  /** The menu of the task: where the pointer was (right click, or touch and hold), or the mark
   *  at the end of the row that was clicked, with the part of the menu it opens. */
  const [menu, setMenu] = useState<{ at?: { x: number; y: number }; anchor?: HTMLElement; start?: 'tag' | 'repeat' } | null>(null);
  /** A finger that is held on the task, and whether its menu opened (the tap that follows is not a click). */
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const held = useRef(false);
  /** The repeat of the task, when it is on. */
  const series = item.seriesId ? week.series.find((s) => s.id === item.seriesId) : undefined;

  useLayoutEffect(() => {
    const el = input.current;
    if (!editing || !el) return;
    el.focus();
    const at = caret.current ?? el.value.length;
    el.setSelectionRange(at, at);
  }, [editing]);
  useEffect(() => () => window.clearTimeout(hold.current?.timer), []);

  const isPicked = picked.ids.has(item.id);
  /** The tasks a choice is for: this one, or all that are picked with it. */
  const group = isPicked && picked.ids.size > 1 ? week.items.filter((i) => picked.ids.has(i.id)) : undefined;

  const edit = (at: number | null = null) => {
    picked.set([]);
    caret.current = at;
    setDraft(item.text);
    setEditing(true);
  };

  /** Keeps what was typed. False: the text is empty, and the task is gone. */
  const commit = (): boolean => {
    if (!editing) return true;
    setEditing(false);
    const taken = takeTag(draft.trim(), tags.all);
    if (!taken.text) week.remove(item.id);
    else if (taken.text !== item.text || taken.tagId) week.update(item.id, { text: taken.text, ...(taken.tagId ? { tagId: taken.tagId } : null) });
    return !!taken.text;
  };

  /** Enter keeps the task and goes on with a new one under it. */
  const onEnter = () => {
    if (commit()) onNext(item);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') setEditing(false);
    else if (e.key === 'Tab') {
      e.preventDefault();
      // The task above it on the page (1.76): the tasks of a day stand in the order of their
      // categories, which is not the order they were made in.
      const row = e.currentTarget.closest<HTMLElement>('.item');
      const tops = [...(row?.closest('.drow')?.querySelectorAll<HTMLElement>('.item[data-id]:not([data-parent])') ?? [])];
      const above = row && !e.shiftKey ? (tops[tops.indexOf(row) - 1]?.dataset.id ?? null) : undefined;
      commit();
      unfold(week.indent(item.id, e.shiftKey, above));
    }
  };

  const endHold = () => {
    window.clearTimeout(hold.current?.timer);
    hold.current = null;
  };

  const done = item.state === 'done';
  const tag = tags.get(item.tagId);
  /** A drag: a task that gets a sub-task opens, so it shows. */
  const placeOpen = (id: string, day: string, parentId: string | null, beforeId: string | null, shown?: string[]) => {
    unfold(parentId);
    week.place(id, day, parentId, beforeId, shown);
  };

  return (
    <li
      className={`item item-${item.state}${child ? ' item-child' : ''}${menu ? ' menu-open' : ''}${isPicked ? ' picked' : ''}`}
      data-id={item.id}
      data-parent={item.parentId ?? undefined}
      style={tag ? tagVar(tags, tag.id) : undefined}
      onContextMenu={(e) => {
        // Not in a menu of Bento that is open. (The menu of the system never shows: App.tsx.)
        if ((e.target as HTMLElement).closest('[data-popover]')) return;
        e.preventDefault();
        // A finger: the hold below opens the menu (some phones also send this, some do not).
        if (held.current || hold.current) return;
        setMenu({ at: { x: e.clientX, y: e.clientY } });
      }}
      onPointerDown={(e) => {
        held.current = false;
        if (e.pointerType !== 'touch' || (e.target as HTMLElement).closest('input, textarea, button, .grip, [data-popover]')) return;
        const x = e.clientX;
        const y = e.clientY;
        endHold();
        hold.current = {
          x,
          y,
          timer: window.setTimeout(() => {
            hold.current = null;
            held.current = true;
            if (window.bentoAndroid?.buzz) void window.bentoAndroid.buzz().catch(() => {});
            else navigator.vibrate?.(8);
            // A little under the finger, so the finger does not hide the first choice.
            setMenu({ at: { x: x - 12, y: y + 14 } });
            noClick();
          }, HOLD_MS),
        };
      }}
      onPointerMove={(e) => {
        // The finger moves: it scrolls the page.
        if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 8) endHold();
      }}
      onPointerUp={() => {
        endHold();
        // Some phones send no click after a long hold: the next tap is a tap again.
        if (held.current) window.setTimeout(() => (held.current = false), 400);
      }}
      onPointerCancel={endHold}
      onClickCapture={(e) => {
        // With Ctrl or Shift, a click picks the task, or lets it go.
        if ((e.ctrlKey || e.metaKey || e.shiftKey) && !(e.target as HTMLElement).closest('[data-popover], input, textarea')) {
          e.stopPropagation();
          e.preventDefault();
          picked.set(isPicked ? [...picked.ids].filter((id) => id !== item.id) : [...picked.ids, item.id]);
          return;
        }
        // The finger that opened the menu lifts: not a click on the task. (A click in the menu
        // itself also comes by here: the menu is a child of the row for React.)
        if (!held.current) return;
        held.current = false;
        if ((e.target as HTMLElement).closest('[data-popover]')) return;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {/* The handle to drag the task by: to another place in the day, or to another day. */}
      <span className="grip" aria-hidden="true" title="Drag to move" onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => startItemDrag(e, item, week.items, placeOpen, picked.ids)}>
        <Icon name="grip" size={14} />
      </span>
      {/* A dropped task can be ticked too: done, it is no longer dropped (1.34). */}
      <button className="tick" aria-label={done ? 'Mark not done' : 'Mark as done'} title={done ? 'Mark not done' : 'Mark as done'} onClick={() => (group ?? [item]).forEach((i) => (done ? i.state === 'done' && week.setState(i.id, 'open') : i.state !== 'done' && week.setState(i.id, 'done')))}>
        {done && <Icon name="check" size={12} />}
      </button>
      {editing ? (
        <TaskField fieldRef={input} value={draft} onText={setDraft} onEnter={onEnter} onBlur={() => void commit()} onKeyDown={onKey} aria-label="Item text" />
      ) : (
        <span className="item-text" tabIndex={0} onClick={(e) => edit(offsetAt(e.currentTarget, e.clientX, e.clientY))} onKeyDown={(e) => e.key === 'Enter' && edit()}>
          {item.text}
        </span>
      )}
      {/* At the end of the row, only that the task repeats (a click opens that part of the menu of
          the task), and for a task with sub-tasks the arrow that folds them away (1.64). No mark of
          its tag since 1.55: its colour is the tag. */}
      {(series || fold) && (
        <span className="item-marks">
          {series && (
            <button
              type="button"
              className="mark-btn rep-mark"
              aria-haspopup="menu"
              aria-label={`Repeats ${describe(series)}`}
              title={`Repeats ${describe(series)}. Click to change it.`}
              onClick={(e) => setMenu(menu?.start === 'repeat' ? null : { anchor: e.currentTarget, start: 'repeat' })}
            >
              <Icon name="repeat" size={13} />
            </button>
          )}
          {fold && (
            <button type="button" className="mark-btn fold-btn" aria-expanded={fold.open} aria-label={fold.open ? `Collapse the sub-tasks of ${item.text}` : `Expand the sub-tasks of ${item.text}`} title={fold.open ? 'Collapse' : `Expand (${fold.count} sub-task${fold.count === 1 ? '' : 's'})`} onClick={() => toggleFold(item.id)}>
              <Icon name="down" size={14} />
            </button>
          )}
        </span>
      )}
      {menu && <ItemMenu at={menu.at} anchor={menu.anchor} start={menu.start} item={item} group={group} week={week} onClose={() => setMenu(null)} />}
    </li>
  );
}

/** The line at the end of a day, or under the sub-tasks of a task (`parent`, 1.44). Type "#" and
 *  a few letters to tag the item. */
function AddLine({ day, label, week, tags, parent }: { day: string; label: string; week: Week; tags: TagTree; parent?: Item }) {
  const [text, setText] = useState('');
  const [tagId, setTagId] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  // The word at the end of the line, when it starts with #: the tags that fit it.
  const token = text.match(/(?:^|\s)#([\p{L}\d_-]{0,40})$/u);
  const q = token ? token[1].toLowerCase() : null;
  const matches = q === null ? [] : tags.all.filter((t) => t.name.toLowerCase().includes(q)).sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name)).slice(0, 6);

  const pick = (id: string) => {
    setTagId(id);
    setText(text.replace(/(^|\s)#[\p{L}\d_-]{0,40}$/u, '$1'));
    setActive(0);
  };

  const add = () => {
    const taken = takeTag(text.trim(), tags.all);
    if (!taken.text) return;
    // Under a task: a sub-task, with the tag of its task (1.42).
    if (parent) week.add(day, taken.text, parent.id, taken.tagId ?? tagId ?? parent.tagId);
    else week.add(day, taken.text, null, tagFor(taken.text, taken.tagId ?? tagId, tags));
    setText('');
    setTagId(null);
  };

  return (
    <div
      className="add"
      onMouseDown={(e) => {
        // A click on the empty room under the items, or beside the text, goes to the text line
        // (not a right click: that opens the menu of an empty place, App.tsx).
        if (e.button !== 0) return;
        if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('add-box')) return;
        e.preventDefault();
        e.currentTarget.querySelector('input')?.focus();
      }}
    >
      {/* The frame is only around the line (until 1.27 it was as high as the room of the day). */}
      <div className="add-box">
      {tagId && tags.get(tagId) && (
        <button className="tagchip pick" style={tagVar(tags, tagId)} title="The next item gets this tag. Click to take it off." onClick={() => setTagId(null)}>
          <TagMark />
          {tags.get(tagId)!.name}
        </button>
      )}
      <input
        className="add-line"
        placeholder="Add…"
        value={text}
        maxLength={2000}
        aria-label={parent ? `Add a sub-task to ${parent.text}` : `Add an item on ${label}`}
        enterKeyHint="done"
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
          } else if (matches.length && (e.key === 'Enter' || e.key === 'Tab')) {
            e.preventDefault();
            pick(matches[Math.min(active, matches.length - 1)].id);
          } else if (e.key === 'Enter') add();
          else if (e.key === 'Backspace' && !text && tagId) setTagId(null);
          else if (e.key === 'Escape') {
            setText('');
            e.currentTarget.blur();
          }
        }}
      />
      {matches.length > 0 && (
        <div className="menu panel add-menu" role="listbox">
          {matches.map((t, i) => (
            <button key={t.id} role="option" aria-selected={i === active} className={i === active ? 'open' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(t.id)}>
              <TagMark style={tagVar(tags, t.id)} />
              <span className="label">{t.name}</span>
              {t.parentId && <span className="key">{tags.get(t.parentId)?.name}</span>}
            </button>
          ))}
        </div>
      )}
      </div>
    </div>
  );
}

/** A line that opens under a task after Enter: type the next task there. Enter adds it and the
 *  line moves under the new one; an empty Enter, Escape or a click elsewhere closes it. */
function InsertLine({ child, onAdd, onClose }: { child: boolean; onAdd: (text: string, stay: boolean) => boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  /** It ends once: the field loses the focus again when the line goes away. */
  const done = useRef(false);
  const end = (stay: boolean) => {
    if (done.current) return;
    done.current = true;
    const added = !!text.trim() && onAdd(text, stay);
    // Added with Enter: the line is under the new task now (a new line). Else it closes.
    if (!(added && stay)) onClose();
  };
  return (
    <li className={`item item-insert${child ? ' item-child' : ''}`}>
      <span className="grip" aria-hidden="true" />
      <span className="tick" aria-hidden="true" />
      <TaskField
        autoFocus
        value={text}
        placeholder="Next task…"
        aria-label="The next task"
        onText={setText}
        onEnter={() => end(true)}
        onBlur={() => end(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            done.current = true;
            onClose();
          }
        }}
      />
    </li>
  );
}

interface DayInfo {
  day: string;
  name: string;
  date: number;
  isToday: boolean;
  items: Item[];
}

function DayRow({ d, week, tags, picked, go }: { d: DayInfo; week: Week; tags: TagTree; picked: Picked; go: (id: string) => void }) {
  /** The tasks stand in the order of their categories on the Tags page (a task without a tag
   *  last); inside a category, in the order they were put by hand. */
  const categories = tags.kids(null);
  const place = (item: Item) => {
    const root = item.tagId ? tags.path(item.tagId)[0] : undefined;
    const at = root ? categories.findIndex((c) => c.id === root.id) : -1;
    return at < 0 ? categories.length : at;
  };
  const top = d.items.filter((i) => !i.parentId).sort((a, b) => place(a) - place(b) || a.sort - b.sort);
  const kidsOf = (id: string) => d.items.filter((i) => i.parentId === id).sort((a, b) => a.sort - b.sort);
  /** The task under which the next one is typed (after Enter in a task). */
  const [insert, setInsert] = useState<string | null>(null);
  /** The tasks whose sub-tasks are folded away on this device (1.64). */
  const folded = useFolded();
  const section = useRef<HTMLElement>(null);

  /** Enter in a task: on with the next one. Under the last task of the day that is the Add line,
   *  under the last sub-task of a task the Add line of its sub-tasks (1.44). */
  const next = (item: Item) => {
    const subs = item.parentId ? kidsOf(item.parentId) : [];
    if (item.parentId && subs[subs.length - 1]?.id === item.id) {
      setInsert(null);
      section.current?.querySelector<HTMLInputElement>(`.item-add[data-parent="${CSS.escape(item.parentId)}"] .add-line`)?.focus();
    } else if (!item.parentId && top[top.length - 1]?.id === item.id && !kidsOf(item.id).length) {
      setInsert(null);
      section.current?.querySelector<HTMLInputElement>('.dtodo > .add .add-line')?.focus();
    } else setInsert(item.id);
  };
  const insertLine = (after: Item) =>
    insert === after.id && (
      <InsertLine
        key={`insert-${after.id}`}
        child={!!after.parentId}
        onClose={() => setInsert((cur) => (cur === after.id ? null : cur))}
        onAdd={(text, stay) => {
          const taken = takeTag(text.trim(), tags.all);
          if (!taken.text) return false;
          // A sub-item gets the tag of its task (1.42); a task gets the tag its name had before.
          const parentTag = after.parentId ? (week.items.find((i) => i.id === after.parentId)?.tagId ?? null) : null;
          const id = week.add(d.day, taken.text, after.parentId, after.parentId ? (taken.tagId ?? parentTag) : tagFor(taken.text, taken.tagId, tags), after.id);
          if (stay) setInsert(id);
          return true;
        }}
      />
    );

  return (
    <section ref={section} className={`drow${d.isToday ? ' today' : ''}`} data-day={d.day} aria-label={`${d.name} ${d.date}`}>
      <div className="dlab">
        <span className="dname">{d.name}</span>
        <span className="dnum">{d.date}</span>
      </div>
      {/* A day has two columns where it is wide enough: the tasks to tick at the left, and at
          the right what other plugins add to a day (the place 'notes.day': the meetings of the
          Calendar plugin). In a narrow day that stands on top. */}
      <div className="dlist">
        <div className="dcols">
          <div className="dtodo">
            <ul className="items">
              {top.map((item) => {
                const kids = kidsOf(item.id);
                // A task with sub-tasks can fold them away (1.64): the arrow at the end of its row.
                const open = !folded.has(item.id);
                return (
                  <li key={item.id} className="item-group">
                    <ul>
                      <ItemRow item={item} week={week} tags={tags} picked={picked} fold={kids.length ? { open, count: kids.length } : undefined} onNext={next} />
                      {/* The next task of a task without sub-items opens right under it; with sub-items, under them. */}
                      {!kids.length && insertLine(item)}
                      {open && kids.map((kid) => [<ItemRow key={kid.id} item={kid} week={week} tags={tags} picked={picked} child onNext={next} />, insertLine(kid)])}
                      {/* Under the last sub-task: an Add line for one more (1.44). */}
                      {open && kids.length > 0 && (
                        <li className="item-add" data-parent={item.id}>
                          <AddLine day={d.day} label={`${d.name} ${d.date}`} week={week} tags={tags} parent={item} />
                        </li>
                      )}
                      {kids.length > 0 && insertLine(item)}
                    </ul>
                  </li>
                );
              })}
            </ul>
            <AddLine day={d.day} label={`${d.name} ${d.date}`} week={week} tags={tags} />
          </div>
          <Slot name="notes.day" day={d.day} isToday={d.isToday} go={go} />
        </div>
      </div>
    </section>
  );
}

/** The part of the width that the days take next to the notes. */
const SPLIT_KEY = 'hq.week.split';
const SPLIT = 0.8 / 1.8;
/** Neither side gets narrower than this, in px. */
const SIDE_MIN = 300;

export function WeekView({ start, mobile, go }: PageProps) {
  const tags = useTags();
  /** The week that shows: its tasks and its notes, and saving them (useWeek.ts). */
  const week = useWeek(start);
  // The loading screen of the start waits for the week (lib/plugins.tsx: waits).
  useEffect(() => {
    if (!week.loading) pageShown();
  }, [week.loading]);
  const today = todayIso();
  const days: DayInfo[] = DAY_NAMES.map((name, i) => {
    const day = addDays(start, i);
    return { day, name, date: fromIso(day).getDate(), isToday: day === today, items: week.items.filter((it) => it.day === day) };
  });
  // (A note widget that asked before these days were on the page: the weekly notes.)
  const [tab, setTab] = useState<'days' | 'notes'>(() => (newNoteWaits() ? 'notes' : 'days'));
  // The days and the weekly notes always show side by side (1.75: the notes are
  // never put away or made larger; until then two buttons did that, and a phone on its side
  // showed only the days at first). On an upright phone they are two tabs.
  const [split, setSplit] = useState(() => {
    const kept = Number(localStorage.getItem(SPLIT_KEY));
    return kept > 0.05 && kept < 0.95 ? kept : SPLIT;
  });
  const spread = useRef<HTMLDivElement>(null);

  // The + of a widget on the home screen (App.tsx: __bentoOpen): the days show, and the Add line
  // of today takes the text.
  useEffect(() => {
    const add = () => {
      setTab('days');
      window.setTimeout(() => {
        const lines = [...document.querySelectorAll<HTMLInputElement>('.drow.today .add-line')].filter((l) => !l.closest('.item-add'));
        const line = lines[lines.length - 1];
        line?.scrollIntoView({ block: 'center' });
        line?.focus();
      }, 60);
    };
    // A note widget (1.84): the weekly notes show, and they make the new note (WeeklyNotes).
    const note = () => setTab('notes');
    window.addEventListener('bento-add', add);
    window.addEventListener('bento-note', note);
    return () => {
      window.removeEventListener('bento-add', add);
      window.removeEventListener('bento-note', note);
    };
  }, []);

  // The week of today opens at today (1.47 on a phone, 1.75 everywhere): when
  // the days are longer than their box, today stands at its top and the days before it are a
  // scroll up. Each time Notes is opened (the page is drawn anew), and for each week that is
  // opened; not again when the answer of the server comes.
  const daysBox = useRef<HTMLDivElement>(null);
  const atToday = useRef('');
  useEffect(() => {
    // (The tab of the days of a phone and the days of a wider window are two lists: each opens at today.)
    const which = `${start} ${mobile ? 'phone' : 'wide'}`;
    if ((mobile && tab !== 'days') || week.loading || atToday.current === which) return;
    atToday.current = which;
    const box = daysBox.current;
    return box ? pinToday(box, '.drow', '.drow.today') : undefined;
  }, [mobile, tab, week.loading, start]);

  /** The line between the days and the notes is dragged: both follow the pointer. */
  const dragSplit = (e: ReactPointerEvent<HTMLDivElement>) => {
    const box = spread.current?.getBoundingClientRect();
    if (e.button !== 0 || !box) return;
    e.preventDefault();
    const bar = e.currentTarget;
    const pointer = e.pointerId;
    const edge = Math.min(0.5, SIDE_MIN / box.width);
    let at = split;
    const onMove = (ev: PointerEvent) => {
      at = Math.max(edge, Math.min(1 - edge, (ev.clientX - box.left) / box.width));
      setSplit(at);
    };
    const end = () => {
      bar.removeEventListener('pointermove', onMove);
      bar.removeEventListener('pointerup', end);
      bar.removeEventListener('pointercancel', end);
      if (bar.hasPointerCapture(pointer)) bar.releasePointerCapture(pointer);
      document.body.classList.remove('resizing-split');
      localStorage.setItem(SPLIT_KEY, String(at));
    };
    bar.setPointerCapture(pointer);
    bar.addEventListener('pointermove', onMove);
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    document.body.classList.add('resizing-split');
  };

  // ---- the tasks that are picked together
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const idsRef = useRef(pickedIds);
  idsRef.current = pickedIds;
  const weekRef = useRef(week);
  weekRef.current = week;
  const picked: Picked = { ids: new Set(pickedIds.filter((id) => week.items.some((i) => i.id === id))), set: setPickedIds };
  // Another week: nothing is picked.
  useEffect(() => setPickedIds([]), [start]);
  const some = pickedIds.length > 0;
  useEffect(() => {
    if (!some) return;
    // A press anywhere else lets them go (not with Ctrl or Shift: that adds to them).
    const press = (e: PointerEvent) => {
      if (e.shiftKey || e.ctrlKey || e.metaKey) return;
      if (!(e.target as HTMLElement).closest?.('.item.picked, [data-popover]')) setPickedIds([]);
    };
    // Delete takes them away, Escape lets them go.
    const key = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest?.('input, textarea, select, [contenteditable="true"], [data-popover]')) return;
      // A menu, a dialog, a drag or a frame that is open hears the key first (1.81: until then
      // Escape let the tasks go and left the menu open, now for one task, and a drag went on).
      if (document.querySelector('[data-popover], .dialog-backdrop') || document.body.classList.contains('dragging-item') || document.body.classList.contains('marquee-on')) return;
      const w = weekRef.current;
      const all = w.items.filter((i) => idsRef.current.includes(i.id));
      if (e.key === 'Escape') setPickedIds([]);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && all.length) {
        for (const i of all) if (!i.parentId || !all.some((p) => p.id === i.parentId)) w.remove(i.id);
        setPickedIds([]);
        toast(all.length === 1 ? 'Deleted 1 task.' : `Deleted ${all.length} tasks.`);
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // (Cards of the weekly notes that are picked let go, and tasks do when a card is picked.)
    const alone = pickedAlone(() => setPickedIds([]));
    document.addEventListener('pointerdown', press, true);
    window.addEventListener("keydown", key, true);
    return () => {
      alone();
      document.removeEventListener('pointerdown', press, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [some]);

  if (week.loadError) {
    return (
      <div className="empty-state panel">
        <p>{week.loadError}</p>
        <button className="btn primary" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }

  // The weekly notes show when the week is there (1.69: cards; until then a canvas).
  const notes = (desktop: boolean) =>
    week.loading ? (
      <div className="wn wn-loading" />
    ) : (
      <WeeklyNotes key={start} week={start} body={week.pageBody} version={week.pageVersion} onChange={week.editPage} head={desktop} />
    );
  const rows = (list: DayInfo[]) => list.map((d) => <DayRow key={d.day} d={d} week={week} tags={tags} picked={picked} go={go} />);
  /** What the week has to say (another device changed the notes; the server cannot be reached):
   *  a line over the page. (Until the plugins the shell drew it.) */
  const notice = week.notice && (
    <div className="banner panel warn" role="status">
      <span>{week.notice}</span>
      <button className="icon-btn" aria-label="Close" onClick={week.clearNotice}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
  /** A frame dragged over the tasks picks them. */
  const marquee = (e: ReactPointerEvent<HTMLDivElement>) => startMarquee(e, pickedIds, setPickedIds);

  if (mobile) {
    return (
      <>
      {notice}
      <div className={`week-mobile${week.loading ? ' is-loading' : ''}`}>
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={tab === 'days'} className={tab === 'days' ? 'active' : ''} onClick={() => setTab('days')}>
            Week
          </button>
          <button role="tab" aria-selected={tab === 'notes'} className={tab === 'notes' ? 'active' : ''} onClick={() => setTab('notes')}>
            Weekly notes
          </button>
        </div>
        {tab === 'days' ? (
          <div ref={daysBox} className="days phone-days" onPointerDown={marquee}>
            {rows(days)}
          </div>
        ) : (
          <div className="notes-pane">{notes(false)}</div>
        )}
      </div>
      </>
    );
  }

  return (
    <>
    {notice}
    <div ref={spread} className={`spread${week.loading ? ' is-loading' : ''}`} style={{ gridTemplateColumns: `minmax(0, ${split}fr) minmax(0, ${1 - split}fr)` } as CSSProperties}>
      <div className="pg days-pg">
        {/* The month only: the title says the week (1.79). */}
        <div className="pg-h">
          <span className="month">{monthYear(start)}</span>
        </div>
        <div ref={daysBox} className="days" onPointerDown={marquee}>
          {/* Every day a row of its own, Saturday and Sunday too (1.45: until
              then the weekend shared one). */}
          {rows(days)}
        </div>
      </div>
      <div
        className="split-bar"
        role="separator"
        aria-orientation="vertical"
        aria-label="The line between the days and the notes"
        title="Drag to make the days or the notes wider. Double-click: as it was."
        style={{ left: `${split * 100}%` }}
        onPointerDown={dragSplit}
        onDoubleClick={() => {
          setSplit(SPLIT);
          localStorage.removeItem(SPLIT_KEY);
        }}
      />
      <div className="pg notes-pane">{notes(true)}</div>
    </div>
    </>
  );
}
