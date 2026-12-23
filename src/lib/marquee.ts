import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { inPage, zoom } from './zoom';

/** A field with text in it: a drag in it picks its words. */
const FIELD = 'input, textarea, [contenteditable="true"]';

/** Drag a frame over the tasks of the week (the same frame as on the canvas): the tasks it
 *  touches are picked. It starts anywhere in the days but on a button, a handle or a field with
 *  text in it; a press that does not move stays a click. With Shift or Ctrl held, the tasks are
 *  added to the ones picked before (`before`). The rows are found in the page (.item[data-id]).
 *  Only for a mouse or a pen: a finger scrolls.
 *  `key`: the data attribute of a row that has its id (data-id). `soft`: the fields that are part
 *  of their thing while they do not have the caret, as the text of a task is (the title of a
 *  card): a drag that starts on one is a frame, and only a press without a move puts the caret
 *  into it. */
export function startMarquee(e: ReactPointerEvent<HTMLElement>, before: string[], onPick: (ids: string[]) => void, rows = '.item[data-id]', { key: attr = 'id', soft }: { key?: string; soft?: string } = {}): void {
  if (e.button !== 0 || e.pointerType === 'touch') return;
  const target = e.target as HTMLElement;
  if (target.closest('button, a, select, .grip, .item-edit, [role="button"], [data-popover]')) return;
  const field = target.closest<HTMLElement>(FIELD);
  if (field) {
    const part = !!soft && field.matches(soft) && field !== document.activeElement;
    const blank = field instanceof HTMLInputElement && !field.value;
    if (!part && !blank) return;
  }

  const scroller = e.currentTarget;
  const pointer = e.pointerId;
  const keep = e.shiftKey || e.ctrlKey || e.metaKey ? before : [];
  const x0 = e.clientX;
  /** Where the press was, in the scrolled page of the days: the frame grows when they scroll.
   *  (In pixels of the window; a scroll is in the page's: lib/zoom.ts.) */
  const scrolled = () => scroller.scrollTop * zoom();
  const y0 = e.clientY + scrolled();
  let x = x0;
  let y = e.clientY;
  let box: HTMLElement | null = null;
  let frame = 0;
  let last = '';

  const update = () => {
    if (!box) return;
    const s = scroller.getBoundingClientRect();
    const left = Math.max(s.left, Math.min(x0, x));
    const right = Math.min(s.right, Math.max(x0, x));
    const top = Math.max(s.top, Math.min(y0 - scrolled(), y));
    const bottom = Math.min(s.bottom, Math.max(y0 - scrolled(), y));
    box.style.left = `${inPage(left)}px`;
    box.style.top = `${inPage(top)}px`;
    box.style.width = `${inPage(Math.max(0, right - left))}px`;
    box.style.height = `${inPage(Math.max(0, bottom - top))}px`;
    // The whole frame counts, also its part that is scrolled away.
    const from = Math.min(y0 - scrolled(), y);
    const to = Math.max(y0 - scrolled(), y);
    const ids = [...keep];
    for (const row of scroller.querySelectorAll<HTMLElement>(rows)) {
      const r = row.getBoundingClientRect();
      const id = row.dataset[attr];
      if (id && r.right >= left && r.left <= right && r.bottom >= from && r.top <= to && !ids.includes(id)) ids.push(id);
    }
    const key = ids.join(' ');
    if (key !== last) {
      last = key;
      onPick(ids);
    }
  };

  /** Near the top or the bottom of the days, they scroll while the pointer stays there. */
  const scroll = () => {
    frame = 0;
    if (!box) return;
    const s = scroller.getBoundingClientRect();
    const by = y < s.top + 36 ? -12 : y > s.bottom - 36 ? 12 : 0;
    if (!by) return;
    const at = scroller.scrollTop;
    scroller.scrollTop += by;
    if (scroller.scrollTop === at) return;
    update();
    frame = requestAnimationFrame(scroll);
  };

  const begin = () => {
    box = document.createElement('div');
    box.className = 'task-marquee';
    document.body.append(box);
    document.body.classList.add('marquee-on');
    // No text of the page is selected by the drag, and no field keeps the focus (also not the
    // field the press was on: the press gave it the caret).
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
      try {
        active.setSelectionRange(0, 0);
      } catch {
        /* a field without a caret (a number, a date) */
      }
    }
    getSelection()?.removeAllRanges();
    if (active instanceof HTMLElement && scroller.contains(active)) active.blur();
    try {
      scroller.setPointerCapture(pointer);
    } catch {
      /* the pointer is gone: the frame ends with the next event */
    }
  };

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointer) return;
    x = ev.clientX;
    y = ev.clientY;
    if (!box) {
      if (Math.hypot(x - x0, y + scroller.scrollTop - y0) < 5) return;
      begin();
    }
    update();
    if (!frame) frame = requestAnimationFrame(scroll);
  };

  /** The click that follows a drag is not a click on what is under the pointer. */
  const noClick = (ev: MouseEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
  };

  const end = () => {
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', end, true);
    window.removeEventListener('pointercancel', end, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', end);
    if (frame) cancelAnimationFrame(frame);
    if (!box) return;
    box.remove();
    box = null;
    document.body.classList.remove('marquee-on');
    if (scroller.hasPointerCapture(pointer)) scroller.releasePointerCapture(pointer);
    window.addEventListener('click', noClick, true);
    window.setTimeout(() => window.removeEventListener('click', noClick, true), 0);
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || !box) return;
    ev.stopPropagation();
    onPick(keep);
    end();
  };

  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', end);
}

/** Things of one kind are picked at a time: who picks says so, and the others let theirs go (a
 *  click with Ctrl on a card of the weekly notes while tasks are picked). For an effect: call it
 *  when something is picked; what it gives ends the listening. */
export function pickedAlone(clear: () => void): () => void {
  const me = {};
  const other = (e: Event) => {
    if ((e as CustomEvent).detail !== me) clear();
  };
  window.dispatchEvent(new CustomEvent('bento-picked', { detail: me }));
  window.addEventListener('bento-picked', other);
  return () => window.removeEventListener('bento-picked', other);
}

/** The things of a page that are picked together, as the tasks of a day are (WeekView has its own
 *  code for them): the cards of the meeting notes, the achievements and the weekly notes. A frame
 *  dragged over them picks (`frame`: the pointer down of the box that scrolls), or a click with
 *  Ctrl or Shift (`hold` and `click` of the thing). A press elsewhere or Escape lets them go, and
 *  so does a press into a field or on a button of a picked one (it is for that one alone). Delete
 *  is for all of them (`onDelete`). `all`: the ids that are on the page now.
 *  Only with a mouse or a pen and keys: a finger has no frame (it scrolls). */
export function usePicked({ rows, key, soft, all, onDelete }: { rows: string; key: string; soft?: string; all: string[]; onDelete: (ids: string[]) => void }) {
  const [kept, setIds] = useState<string[]>([]);
  const ids = kept.filter((id) => all.includes(id));
  const now = useRef({ ids, onDelete });
  now.current = { ids, onDelete };
  const some = ids.length > 0;

  useEffect(() => {
    if (!some) return;
    const press = (e: PointerEvent) => {
      // (With Ctrl or Shift: that adds to them.)
      if (e.shiftKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement;
      if (t.closest?.('[data-popover]')) return;
      const on = t.closest?.(`${rows}.picked`);
      // On a picked one they stay: its menu is for all of them.
      if (on && (e.button !== 0 || !t.closest(`${FIELD}, button`))) return;
      setIds([]);
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest?.(`${FIELD}, select, [data-popover]`)) return;
      // A menu, a dialog, a drag or a frame that is open hears the key first.
      if (document.querySelector('[data-popover], .dialog-backdrop') || document.body.classList.contains('dragging-card') || document.body.classList.contains('marquee-on')) return;
      if (e.key === 'Escape') setIds([]);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && now.current.ids.length) {
        now.current.onDelete(now.current.ids);
        setIds([]);
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const alone = pickedAlone(() => setIds([]));
    document.addEventListener('pointerdown', press, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      alone();
      document.removeEventListener('pointerdown', press, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [some, rows]);

  /** A press or a click with Ctrl or Shift picks the thing: not on a button, a link, a text of
   *  lines (Ctrl+click opens a link there) or a field that has the caret (Shift+click is its own). */
  const picks = (e: ReactMouseEvent): boolean => {
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey || e.shiftKey)) return false;
    const t = e.target as HTMLElement;
    if (t.closest('button, a, select, [contenteditable="true"], [data-popover]')) return false;
    const field = t.closest(FIELD);
    return !field || field !== document.activeElement;
  };

  return {
    ids,
    set: setIds,
    has: (id: string) => ids.includes(id),
    /** What a choice of the menu of this thing is for: it alone, or all that are picked with it. */
    group: (id: string): string[] => (ids.length > 1 && ids.includes(id) ? ids : [id]),
    frame: (e: ReactPointerEvent<HTMLElement>) => startMarquee(e, ids, setIds, rows, { key, soft }),
    /** The mouse down of a thing: with Ctrl or Shift the press does not put the caret into its
     *  field, and neither does a right click on one of several picked (its menu is for all). */
    hold: (e: ReactMouseEvent) => {
      const forAll = e.button === 2 && ids.length > 1 && e.currentTarget.classList.contains('picked') && !(e.target as HTMLElement).closest('[data-popover]');
      if (picks(e) || forAll) e.preventDefault();
    },
    /** The click of a thing, before its own (capture). True: it picked the thing, or let it go. */
    click: (e: ReactMouseEvent, id: string): boolean => {
      if (!picks(e)) return false;
      e.stopPropagation();
      e.preventDefault();
      // (A field elsewhere that had the caret: Delete is for the picked ones now.)
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.matches(FIELD)) active.blur();
      setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
      return true;
    },
  };
}

export type PickedThings = ReturnType<typeof usePicked>;
