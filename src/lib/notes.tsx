import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../components/Icon';
import { TagChip } from '../components/TagPicker';
import { api, ApiError, newId, type Note, type NoteKind } from './api';
import { todayIso } from './dates';
import { beforeLeave } from './desktop';
import { overlay, own, pendingOf, queue, ready, Shadow } from './outbox';
import { Signal } from './signal';
import { Changes, copyGet, copyPut } from './store';
import { useTags } from './tags';
import { remember } from './undo';

/* A page of notes: cards by date, the newest first. Two plugins have one: the meeting notes and the achievements. What they
 * share is here: the list and its copy on this device, saving, Undo, the lines of the months or
 * years, the filter by tag. What a card looks like is the plugin's own. */

/** Notes are saved this long after the last key. */
const SAVE_DELAY_MS = 600;

/** The lists as they were last on the page since Bento opened. */
const seen = new Map<NoteKind, Note[]>();
/** Counts up when a list in the memory changes: who shows something of the notes outside their
 *  page (the mark of a meeting that has notes) is drawn again. */
export const notesSeen = new Signal(0);
const keep = (kind: NoteKind, list: Note[]): void => {
  seen.set(kind, list);
  notesSeen.set(notesSeen.value + 1);
};
/** The pages of a kind that show now: they keep the list right themselves. */
const pages = new Map<NoteKind, number>();
const noteChanges = new Changes();
const shadow = new Shadow<Note>();

const putNote = (note: Note): void => void queue(`note:${note.id}`, { path: `/api/notes/${note.id}`, body: note, before: shadow.next(note), both: ['body'] }, noteChanges.begin(note.id));
function dropNote(id: string): void {
  shadow.set(id, null);
  void queue(`note:${id}`, { method: 'DELETE', path: `/api/notes/${id}` }, noteChanges.begin(id));
}
/** The notes of a kind as they were read, with what waits here on top. */
const withWaiting = (kind: NoteKind, list: Note[]): Note[] => overlay('note:', list, (v) => ((v as Note).kind === kind ? (v as Note) : undefined));
const readCopy = (kind: NoteKind): Promise<Note[] | undefined> =>
  Promise.all([copyGet<Note[]>(`notes:${kind}`), ready]).then(([c]) => {
    if (!Array.isArray(c)) return undefined;
    shadow.saw(c);
    return withWaiting(kind, c);
  });

/** The notes of a kind as they were last on a page or read; undefined: not yet since Bento
 *  opened. For who asks outside the page (does a meeting of the calendar have notes?). */
export const peekNotes = (kind: NoteKind): Note[] | undefined => seen.get(kind);

/** Read the notes of a kind into the memory, quietly: the copy on this device first, then the
 *  server. A page of that kind that shows reads them itself. */
export async function primeNotes(kind: NoteKind): Promise<void> {
  if (seen.has(kind)) return;
  const copy = await readCopy(kind).catch(() => undefined);
  if (!seen.has(kind) && !pages.get(kind) && copy) keep(kind, copy);
  try {
    const data = await api.notes(kind);
    shadow.saw(data.notes.filter((n) => !pendingOf('note:').has(n.id)));
    if (pages.get(kind)) return;
    keep(kind, withWaiting(kind, data.notes));
    copyPut(`notes:${kind}`, data.notes);
  } catch {
    // Not reached: the page asks again when it opens.
  }
}

/** The pages of notes that show hear when Undo or Redo puts a note back or away (1.57). */
const noteSet = new Set<(id: string, note: Note | null, outside?: boolean) => void>();

/** A note as it was (Undo) or became (Redo), or away (null): saved, in the memory, on the page. */
export function setNoteTo(kind: NoteKind, id: string, note: Note | null): void {
  if (note) putNote(note);
  else dropNote(id);
  inSeen(kind, id, note);
  for (const fn of noteSet) fn(id, note);
}
function inSeen(kind: NoteKind, id: string, note: Note | null): void {
  const list = seen.get(kind);
  if (list) keep(kind, note ? (list.some((n) => n.id === id) ? list.map((n) => (n.id === id ? note : n)) : [note, ...list]) : list.filter((n) => n.id !== id));
}
// Another window changed a note, or the server put the changes of two devices together.
own('note:', {
  changes: noteChanges,
  apply: (id, v) => {
    const note = v as Note | null;
    shadow.set(id, note);
    for (const kind of ['meeting', 'achievement'] as const) if (!note || note.kind === kind) inSeen(kind, id, note);
    for (const fn of noteSet) fn(id, note, true);
  },
});

/** A text field that is as high as its text. `closes` (an achievement): Enter and Escape close
 *  the field, as in every text of one thing; Ctrl+Enter (or Shift+Enter) starts a new line. */
export function AutoText({ value, placeholder, onChange, label, closes }: { value: string; placeholder: string; onChange: (v: string) => void; label: string; closes?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  /** Where the caret goes after a line that was started with Ctrl+Enter. */
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight}px`;
    if (caret.current !== null) {
      t.selectionStart = t.selectionEnd = caret.current;
      caret.current = null;
    }
  }, [value]);
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const t = e.currentTarget;
    if (e.key === 'Escape') t.blur();
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const at = t.selectionStart;
        caret.current = at + 1;
        onChange(`${t.value.slice(0, at)}\n${t.value.slice(t.selectionEnd)}`);
      } else t.blur();
    }
  };
  return <textarea ref={ref} className="note-body" rows={2} value={value} placeholder={placeholder} aria-label={label} spellCheck onChange={(e) => onChange(e.target.value)} onKeyDown={closes ? onKey : undefined} />;
}

/** How the notes of a page are grouped (by month or by year), and the tag they are filtered by,
 *  kept on this device for each page (1.56: the meeting notes too). */
const GROUP_KEY: Record<NoteKind, string> = { achievement: 'bento.achievements.group', meeting: 'bento.meetings.group' };
const FILTER_KEY: Record<NoteKind, string> = { achievement: 'bento.achievements.tag', meeting: 'bento.meetings.tag' };

/** The notes of one kind: the list, and what changes it. */
export function useNotes(kind: NoteKind) {
  const tags = useTags();
  // The list as it was last on this page shows at once; the server is asked too (lib/store.ts).
  const [notes, setNotes] = useState<Note[]>(() => seen.get(kind) ?? []);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => !seen.has(kind));
  /** True once the server answered (or failed) on this mount. */
  const [synced, setSynced] = useState(false);
  /** The note that was just made: it has the caret, and shows also when a filter would hide it. */
  const [fresh, setFresh] = useState<string | null>(null);
  const timers = useRef(new Map<string, number>());
  const latest = useRef(new Map<string, Note>());

  const flush = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
    const note = latest.current.get(id);
    if (note) putNote(note);
  }, []);

  useEffect(() => {
    pages.set(kind, (pages.get(kind) ?? 0) + 1);
    return () => void pages.set(kind, (pages.get(kind) ?? 1) - 1);
  }, [kind]);

  useEffect(() => {
    let cancelled = false;
    const pending = timers.current;
    setError(null);
    setSynced(false);
    let answered = false;
    const asked = performance.now();
    // Not shown since Bento opened: the copy on this device, until the server answers.
    if (!seen.has(kind)) {
      void readCopy(kind).then((copy) => {
        if (cancelled || answered || !copy) return;
        const mine = latest.current;
        const ids = new Set(copy.map((n) => n.id));
        setNotes((local) => [...local.filter((n) => !ids.has(n.id)), ...copy.map((n) => mine.get(n.id) ?? n)]);
        setLoading(false);
      });
    }
    api
      .notes(kind)
      .then((data) => {
        if (cancelled) return;
        answered = true;
        // Notes added, edited or deleted here since the request left stay as they are here.
        const mine = latest.current;
        const waits = pendingOf('note:');
        shadow.saw(data.notes.filter((n) => !noteChanges.newer(n.id, asked)));
        const list = withWaiting(kind, data.notes);
        const ids = new Set(list.map((n) => n.id));
        setNotes((local) => [
          ...local.filter((n) => n.kind === kind && !ids.has(n.id) && (mine.has(n.id) || noteChanges.newer(n.id, asked))),
          ...list.flatMap((n) => (noteChanges.newer(n.id, asked) && !waits.has(n.id) ? (mine.has(n.id) ? [mine.get(n.id)!] : []) : [mine.get(n.id) ?? n])),
        ]);
        setLoading(false);
        setSynced(true);
      })
      // With a list on the page, a miss is quiet: the dot of a save says when the server cannot be reached.
      .catch((err) => {
        if (cancelled) return;
        answered = true;
        setLoading((was) => {
          if (was) setError(err instanceof ApiError ? err.message : 'the notes could not be loaded');
          return false;
        });
        setSynced(true);
      });
    return () => {
      cancelled = true;
      // What is not saved yet is saved now.
      for (const id of [...pending.keys()]) flush(id);
    };
  }, [kind, flush]);

  // The list goes into the memory and into the copy on this device.
  useEffect(() => {
    if (loading) return;
    keep(kind, notes);
    const timer = window.setTimeout(() => copyPut(`notes:${kind}`, notes), 500);
    return () => window.clearTimeout(timer);
  }, [notes, loading, kind]);

  // Before the window closes or Bento updates: save what is being typed now.
  useEffect(() => {
    const pending = timers.current;
    const saveNow = () => {
      for (const id of [...pending.keys()]) flush(id);
    };
    beforeLeave.add(saveNow);
    return () => void beforeLeave.delete(saveNow);
  }, [flush]);

  // Undo or Redo put a note back, changed it or took it away.
  useEffect(() => {
    const set = (id: string, note: Note | null, outside?: boolean) => {
      const timer = timers.current.get(id);
      // (Written in right now: that is saved next, and the server puts the two together.)
      if (outside && timer) return;
      if (timer) window.clearTimeout(timer);
      timers.current.delete(id);
      if (!note) {
        latest.current.delete(id);
        setNotes((all) => all.filter((n) => n.id !== id));
        return;
      }
      if (note.kind !== kind) return;
      latest.current.set(id, note);
      setNotes((all) => (all.some((n) => n.id === id) ? all.map((n) => (n.id === id ? note : n)) : [note, ...all]));
    };
    noteSet.add(set);
    return () => void noteSet.delete(set);
  }, [kind]);

  const change = (note: Note, patch: Partial<Note>, now = false) => {
    const next = { ...note, ...patch };
    // A date or a tag (kept at once) is a step of Undo; a text when its field is left (below).
    if (now) remember(patch.tagId !== undefined ? 'tag' : 'date', () => setNoteTo(kind, note.id, note), () => setNoteTo(kind, note.id, next));
    setNotes((all) => all.map((n) => (n.id === note.id ? next : n)));
    latest.current.set(note.id, next);
    const timer = timers.current.get(note.id);
    if (timer) window.clearTimeout(timer);
    if (now) flush(note.id);
    else timers.current.set(note.id, window.setTimeout(() => flush(note.id), SAVE_DELAY_MS));
  };

  /** Only the notes with this tag or a tag under it (1.56). */
  const [filterId, setFilterState] = useState<string | null>(() => localStorage.getItem(FILTER_KEY[kind]));
  const setFilter = (id: string | null) => {
    if (id) localStorage.setItem(FILTER_KEY[kind], id);
    else localStorage.removeItem(FILTER_KEY[kind]);
    setFilterState(id);
  };
  const filter = tags.get(filterId);
  const within = filter ? tags.under(filter.id) : null;

  /** A new note of today, in the list and saved. Gives it. `init`: what it starts with (a note
   *  made from a meeting: its day, title, tag and meeting). */
  const add = (init: Partial<Note> = {}): Note => {
    // With a filter, a new note has its tag (it would not show else).
    const note: Note = { id: newId(), kind, day: todayIso(), title: '', body: '', tagId: filter?.id ?? null, ...init };
    setNotes((all) => [note, ...all]);
    latest.current.set(note.id, note);
    setFresh(note.id);
    flush(note.id);
    remember('new note', () => setNoteTo(kind, note.id, null), () => setNoteTo(kind, note.id, note));
    return note;
  };

  /** The text of a note as it was when one of its fields got the focus: when the card is left
   *  with another text, that is a step of Undo of its own. */
  const editStart = useRef(new Map<string, Note>());
  const editFocus = (note: Note, target: EventTarget) => {
    if (!(target as HTMLElement).closest?.('.note-title, textarea, [contenteditable="true"]') || editStart.current.has(note.id)) return;
    editStart.current.set(note.id, latest.current.get(note.id) ?? note);
  };
  const editBlur = (note: Note, card: HTMLElement, next: EventTarget | null) => {
    if (next && card.contains(next as Node)) return;
    const start = editStart.current.get(note.id);
    editStart.current.delete(note.id);
    const end = latest.current.get(note.id);
    if (!start || !end || (start.title === end.title && start.body === end.body)) return;
    remember('edit', () => setNoteTo(kind, note.id, { ...end, title: start.title, body: start.body }), () => setNoteTo(kind, note.id, end), true);
  };

  /** The note as it is here now. */
  const noteOf = (id: string): Note | undefined => latest.current.get(id) ?? notes.find((n) => n.id === id);

  /** Delete a note: a step of Undo. */
  const remove = (id: string) => {
    const was = noteOf(id);
    if (was) remember('delete', () => setNoteTo(kind, id, was), () => setNoteTo(kind, id, null));
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
    latest.current.delete(id);
    setNotes((all) => all.filter((n) => n.id !== id));
    dropNote(id);
  };

  /** The notes stand by date, the newest first, under a line for each month or each year (the
   *  meeting notes too since 1.56). */
  const [group, setGroupState] = useState<'month' | 'year'>(() => (localStorage.getItem(GROUP_KEY[kind]) === 'year' ? 'year' : 'month'));
  const setGroup = (next: 'month' | 'year') => {
    localStorage.setItem(GROUP_KEY[kind], next);
    setGroupState(next);
  };

  const sorted = [...notes].sort((a, b) => b.day.localeCompare(a.day));
  /** The notes that show: all, or those of the filter. A note that was just made shows also
   *  without that tag (yet), and so does `also` (a note that was asked for from elsewhere). */
  const visible = (also?: string): Note[] => (within ? sorted.filter((n) => within.has(tags.get(n.tagId)?.id ?? '') || n.id === fresh || n.id === also) : sorted);

  return { kind, tags, notes, setNotes, error, loading, synced, fresh, setFresh, latest, flush, change, add, editFocus, editBlur, noteOf, remove, group, setGroup, byYear: group === 'year', filter, within, setFilter, visible };
}

export type NotesList = ReturnType<typeof useNotes>;

/** Over the notes: only the notes of a tag (and of the tags under it) and back to all (1.56), and
 *  a line for each month or each year. */
export function NotesTools({ list }: { list: NotesList }) {
  const { kind, filter, setFilter, byYear, setGroup } = list;
  return (
    <div className="listv-tools">
      <TagChip tagId={filter?.id ?? null} onPick={setFilter} placeholder="Filter by tag" clearLabel="Clear filter" />
      {filter && (
        <button className="btn" onClick={() => setFilter(null)}>
          <Icon name="close" size={13} />
          Clear filter
        </button>
      )}
      <span className="grow" />
      <div className="seg small" role="group" aria-label={kind === 'meeting' ? 'Group the meeting notes' : 'Group the achievements'}>
        <button className={byYear ? '' : 'active'} aria-pressed={!byYear} title="A line for each month" onClick={() => setGroup('month')}>
          Month
        </button>
        <button className={byYear ? 'active' : ''} aria-pressed={byYear} title="A line for each year" onClick={() => setGroup('year')}>
          Year
        </button>
      </div>
    </div>
  );
}
