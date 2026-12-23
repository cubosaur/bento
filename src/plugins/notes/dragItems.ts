import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Item } from '../../lib/api';
import { inPage, zoom } from '../../lib/zoom';

/** Drag a task by its handle: within its day, to another day of the week, into or out of the
 *  sub-items of a task. Dropped on the middle of a task, it becomes a sub-item of it (the task
 *  lights up). Between two tasks, the copy that follows the pointer says the level (1.42): moved
 *  to the right, past the left edge of the tasks, it is a sub-item of the task above (or one
 *  more of its task), and that task lights up; else a task of its own. While it moves, a copy of the row follows the pointer
 *  and a line shows where it lands. The rows are found in the page (.drow[data-day], .item[data-id]); the drop is
 *  given to `place` (useWeek.ts). Escape, or a drop outside the days, changes nothing.
 *  `picked`: the tasks that are picked together (a frame dragged over them); when the task is
 *  one of them, they all move, in the order they have on the page. */
export function startItemDrag(e: ReactPointerEvent<HTMLElement>, item: Item, items: Item[], place: (id: string, day: string, parentId: string | null, beforeId: string | null, shown?: string[]) => void, picked?: Set<string>): void {
  if (e.button !== 0) return;
  const grip = e.currentTarget;
  const row = grip.closest<HTMLElement>('.item');
  if (!row) return;
  e.preventDefault();
  // What a drag that did not end may have left (1.42): it never stays on the page.
  for (const el of document.querySelectorAll('.item.drag-ghost, .drop-line')) el.remove();

  /** The tasks to place: this one, or all that are picked (a sub-item goes with its task). */
  const group = picked && picked.size > 1 && picked.has(item.id) ? [...document.querySelectorAll<HTMLElement>('.item[data-id]')].map((el) => el.dataset.id!).filter((id) => picked.has(id) && !picked.has(items.find((i) => i.id === id)?.parentId ?? '')) : [item.id];
  /** A task and its sub-items move together. */
  const moving = new Set([...group, ...items.filter((i) => i.parentId && group.includes(i.parentId)).map((i) => i.id)]);
  const hasKids = moving.size > group.length;
  const x0 = e.clientX;
  const y0 = e.clientY;
  const box = row.getBoundingClientRect();
  const scroller = row.closest<HTMLElement>('.days');
  const pointer = e.pointerId;
  let ghost: HTMLElement | null = null;
  let line: HTMLElement | null = null;
  /** `shown`: the tasks of the day in the order of the page (they stand in the order of their
   *  categories, not of their numbers), for a drop at top level. */
  let drop: { day: string; parentId: string | null; beforeId: string | null; shown?: string[] } | null = null;

  const begin = () => {
    ghost = row.cloneNode(true) as HTMLElement;
    ghost.className = `${row.className} drag-ghost`;
    ghost.removeAttribute('data-id');
    ghost.style.width = `${inPage(box.width)}px`;
    if (group.length > 1) ghost.dataset.count = String(group.length);
    line = document.createElement('div');
    line.className = 'drop-line';
    line.hidden = true;
    document.body.append(ghost, line);
    for (const el of document.querySelectorAll<HTMLElement>('.item[data-id]')) if (moving.has(el.dataset.id!)) el.classList.add('dragging');
    document.body.classList.add('dragging-item');
  };

  const showLine = (left: number, top: number, width: number) => {
    if (!line) return;
    line.hidden = false;
    // (Measured in pixels of the window, set in the page's: lib/zoom.ts.)
    line.style.left = `${inPage(left)}px`;
    line.style.top = `${inPage(top) - 1}px`;
    line.style.width = `${Math.max(24, inPage(width))}px`;
  };

  const parentOf = (r: HTMLElement | undefined) => r?.dataset.parent || null;
  /** The task that would take what is dragged as a sub-item lights up. */
  let onto: HTMLElement | null = null;
  const light = (r: HTMLElement | null) => {
    if (onto === r) return;
    onto?.classList.remove('drop-onto');
    onto = r;
    onto?.classList.add('drop-onto');
  };

  /** Where the task would land with the pointer here; `gx`: the left edge of the copy. */
  const find = (x: number, y: number, gx: number): typeof drop => {
    const drow = document.elementFromPoint(x, y)?.closest<HTMLElement>('.drow[data-day]');
    light(null);
    if (!drow) {
      if (line) line.hidden = true;
      return null;
    }
    const day = drow.dataset.day!;
    const rows = [...drow.querySelectorAll<HTMLElement>('.item[data-id]')].filter((r) => !moving.has(r.dataset.id!));
    if (!rows.length) {
      const add = (drow.querySelector('.add') ?? drow).getBoundingClientRect();
      showLine(add.left, add.top + 1, add.width);
      return { day, parentId: null, beforeId: null };
    }
    // The row nearest to the pointer (a wide day has two columns of rows).
    let best = rows[0];
    let nearest = Infinity;
    for (const r of rows) {
      const b = r.getBoundingClientRect();
      const dx = x < b.left ? b.left - x : x > b.right ? x - b.right : 0;
      const dy = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
      if (dx * 3 + dy < nearest) {
        nearest = dx * 3 + dy;
        best = r;
      }
    }
    const b = best.getBoundingClientRect();
    // On the middle of a task: a sub-item of it (of its task, when it is a sub-item itself, right
    // after it). A task with sub-items of its own cannot be one.
    if (!hasKids && x >= b.left && x <= b.right && y > b.top + b.height * 0.28 && y < b.bottom - b.height * 0.28) {
      const parentId = parentOf(best) ?? best.dataset.id!;
      const nextRow = rows[rows.indexOf(best) + 1];
      light(drow.querySelector<HTMLElement>(`.item[data-id="${CSS.escape(parentId)}"]`) ?? best);
      if (line) line.hidden = true;
      return { day, parentId, beforeId: parentOf(best) && parentOf(nextRow) === parentId ? nextRow.dataset.id! : null };
    }
    let after = y > b.top + b.height / 2;
    let pos = rows.indexOf(best) + (after ? 1 : 0);
    let parentId: string | null = null;
    if (hasKids) {
      // A task with sub-items stays at top level: it goes after the whole group.
      while (parentOf(rows[pos])) {
        pos++;
        after = true;
      }
    } else if (parentOf(rows[pos])) parentId = parentOf(rows[pos]);
    else {
      // The copy moved to the right, past the left edge of the tasks: a sub-item of the task
      // above, or one more of its task (1.42).
      const above = rows[pos - 1];
      const top = rows.find((r) => !parentOf(r)) ?? rows[0];
      if (above && gx > top.getBoundingClientRect().left + SUB * zoom()) parentId = parentOf(above) ?? above.dataset.id!;
    }
    if (parentId) light(drow.querySelector<HTMLElement>(`.item[data-id="${CSS.escape(parentId)}"]`));

    let beforeId: string | null = null;
    if (parentId) beforeId = parentOf(rows[pos]) === parentId ? rows[pos].dataset.id! : null;
    else {
      let k = pos;
      while (parentOf(rows[k])) k++;
      beforeId = rows[k]?.dataset.id ?? null;
    }

    const under = after || !rows[pos];
    const ref = under ? rows[pos - 1] : rows[pos];
    const r = ref.getBoundingClientRect();
    const left = r.left + ((parentId ? 22 : 0) - (parentOf(ref) ? 22 : 0)) * zoom();
    showLine(left, under ? r.bottom + 1 : r.top, r.right - left);
    return { day, parentId, beforeId, shown: parentId ? undefined : rows.filter((x) => !parentOf(x)).map((x) => x.dataset.id!) };
  };

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointer) return;
    // The button was let go where the page did not hear it (outside the window): no drop.
    if (ev.buttons === 0) return end(false);
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      begin();
    }
    ghost!.style.left = `${inPage(box.left + ev.clientX - x0)}px`;
    ghost!.style.top = `${inPage(box.top + ev.clientY - y0)}px`;
    if (scroller) {
      const s = scroller.getBoundingClientRect();
      if (ev.clientY < s.top + 40) scroller.scrollTop -= 14;
      else if (ev.clientY > s.bottom - 40) scroller.scrollTop += 14;
    }
    drop = find(ev.clientX, ev.clientY, box.left + ev.clientX - x0);
  };

  let over = false;
  const end = (commit: boolean) => {
    if (over) return;
    over = true;
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', onCancel);
    document.removeEventListener('visibilitychange', onCancel);
    if (grip.isConnected && grip.hasPointerCapture(pointer)) grip.releasePointerCapture(pointer);
    const dragged = !!ghost;
    ghost?.remove();
    line?.remove();
    light(null);
    for (const el of document.querySelectorAll('.item.dragging')) el.classList.remove('dragging');
    document.body.classList.remove('dragging-item');
    if (commit && dragged && drop) {
      // Each one lands before the same task, so the picked ones keep their order; the next one
      // sees the one before it in its place on the page.
      let shown = drop.shown;
      for (const id of group) {
        place(id, drop.day, drop.parentId, drop.beforeId, shown);
        if (shown) {
          const at = drop.beforeId ? shown.indexOf(drop.beforeId) : -1;
          shown = [...shown];
          shown.splice(at < 0 ? shown.length : at, 0, id);
        }
      }
    }
  };
  const onUp = (ev: PointerEvent) => ev.pointerId === pointer && end(true);
  const onCancel = () => end(false);
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape') return;
    ev.stopPropagation();
    end(false);
  };

  // On the window, not on the handle (1.42): when the row of the task was drawn again during
  // the drag, its handle heard nothing more, and the copy stayed on the page, on every page.
  // Leaving the window (another program, another tab) ends the drag too.
  try {
    grip.setPointerCapture(pointer);
  } catch {
    /* synthetic or already-ended pointer: window listeners still clean up */
  }
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', onCancel);
  document.addEventListener('visibilitychange', onCancel);
}

/** How far right of the left edge of the tasks the copy must be to make a sub-item, in px (a
 *  sub-item stands 22 px in). */
const SUB = 14;
