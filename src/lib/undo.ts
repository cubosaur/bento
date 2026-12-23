import type { Choice } from '../components/ItemMenus';
import { TOUCH_DEVICE } from './app';
import { Signal, toast } from './signal';

/* Undo and redo for the whole page (1.57: Ctrl+Z wherever possible, and Undo in
 * the right-click menus and in the menu of an empty place).
 *
 * What the person changes in the data of Bento is remembered here as steps: a task (src/plugins/notes/useWeek.ts:
 * new, text, tick, tag, move, delete, repeat), an event (new, change, move, delete, a paste, an
 * import; the tag and participation of a Google event), a note (new, delete, date, tag, its text
 * once the field is left) and a tag (new, rename, colour, its
 * place) and the weekly notes (src/plugins/notes/WeeklyNotes.tsx: a card, its text and title once the field
 * is left, its tag, a move, a picture, each line of a sketch). Each part of a step knows how to go back and forth: it puts the things as they were
 * (or as they became) on the page and saves them, as any change is saved. All that one action
 * of the person does (one click, one key, one drag) is one step: a new press of a key or of the
 * pointer starts the next one. Not here: the text in a field that has the focus (the field's own undo), the delete of a tag (it asks
 * first, and the server moves what it had), and the settings (but the order of the tabs: they are
 * dragged in the sidebar too, lib/plugins.tsx).
 * The steps live in this window only, the last MAX of them. */

/** Whether a part of a step can run now: 'later' (it is locked: the step stays where it is), 'never'
 *  (what it was about is gone: the step goes). The part itself says why, in a toast. */
export type Can = 'yes' | 'later' | 'never';

interface Part {
  undo: () => void;
  redo: () => void;
  can?: (back: boolean) => Can;
}
interface Step {
  /** What it did, a word or two for the menu: "Undo move". */
  label: string;
  parts: Part[];
  /** Parts of the same action still come into it. */
  open: boolean;
}

const MAX = 100;
const done: Step[] = [];
const undone: Step[] = [];
/** What Undo and Redo would take back or do again now (null: nothing). */
export const history = new Signal<{ undo: string | null; redo: string | null }>({ undo: null, redo: null });
/** While a step is taken back or done again, its changes are no new step. */
let replaying = false;

const tell = () => history.set({ undo: done[done.length - 1]?.label ?? null, redo: undone[undone.length - 1]?.label ?? null });

/** A change the person made: how to take it back, and how to do it again. `alone`: a step of
 *  its own (a text kept when its field is left: the click that left it is another action). `can`: asked
 *  before any part of the step runs. */
export function remember(label: string, undo: () => void, redo: () => void, alone = false, can?: Part['can']): void {
  if (replaying) return;
  const last = done[done.length - 1];
  if (last?.open && !alone) last.parts.push({ undo, redo, can });
  else {
    if (last) last.open = false;
    done.push({ label, parts: [{ undo, redo, can }], open: !alone });
    if (done.length > MAX) done.shift();
  }
  undone.length = 0;
  tell();
}

// A new press of a key or of the pointer is a new action: what comes then is a new step.
const close = () => {
  const last = done[done.length - 1];
  if (last) last.open = false;
};
window.addEventListener('keydown', close, true);
window.addEventListener('pointerdown', close, true);

function run(step: Step, back: boolean): void {
  replaying = true;
  try {
    // Back in the reverse order: the last part first.
    for (const part of back ? [...step.parts].reverse() : step.parts) (back ? part.undo : part.redo)();
  } finally {
    replaying = false;
  }
}

/** The next step of a list, off the list; none when it cannot run now. All of a step or nothing of it. */
function take(from: Step[], back: boolean): Step | null {
  const step = from[from.length - 1];
  if (!step) return null;
  for (const part of step.parts) {
    const can = part.can?.(back) ?? 'yes';
    if (can === 'yes') continue;
    if (can === 'never') {
      from.pop();
      tell();
    }
    return null;
  }
  return from.pop()!;
}

/** Take back the last step (Ctrl+Z). */
export function undo(): void {
  const step = take(done, true);
  if (!step) return;
  step.open = false;
  run(step, true);
  undone.push(step);
  tell();
  toast(`Undone: ${step.label}`);
}

/** Do again the last step that was taken back (Ctrl+Y, Ctrl+Shift+Z). */
export function redo(): void {
  const step = take(undone, false);
  if (!step) return;
  run(step, false);
  done.push(step);
  tell();
  toast(`Redone: ${step.label}`);
}

/** Undo and Redo in a menu (RowMenu): off while there is nothing to take back or do again. */
export function undoChoice(): Exclude<Choice, 'sep'> {
  const what = history.value.undo;
  return { icon: 'undo', label: what ? `Undo ${what}` : 'Undo', key: TOUCH_DEVICE ? undefined : 'Ctrl+Z', disabled: !what, onPick: undo };
}
export function redoChoice(): Exclude<Choice, 'sep'> {
  const what = history.value.redo;
  return { icon: 'redo', label: what ? `Redo ${what}` : 'Redo', key: TOUCH_DEVICE ? undefined : 'Ctrl+Y', disabled: !what, onPick: redo };
}
