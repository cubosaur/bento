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
 * The steps live in this window only, the last MAX of them.
 *
 * A canvas that is open has steps of its own (`undoPlace`): Ctrl+Z in it takes back what was done
 * there, never something of another page, and not the canvas itself. All other pages share theirs. */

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
  /** Where it was done (undoPlace). */
  place: string;
}

const MAX = 100;
const done: Step[] = [];
const undone: Step[] = [];
/** What Undo and Redo would take back or do again now (null: nothing). */
export const history = new Signal<{ undo: string | null; redo: string | null }>({ undo: null, redo: null });
/** While a step is taken back or done again, its changes are no new step. */
let replaying = false;
/** Where the person is: '' on the pages that share their steps. */
let here = '';
/** The step that parts of the same action still come into. */
let open: Step | null = null;

const lastOf = (steps: Step[], place: string) => steps.findLastIndex((s) => s.place === place);
const tell = () => history.set({ undo: done[lastOf(done, here)]?.label ?? null, redo: undone[lastOf(undone, here)]?.label ?? null });

/** What is on the page now has steps of its own ('': it has none). */
export function undoPlace(place: string): void {
  if (place === here) return;
  here = place;
  open = null;
  tell();
}

/** A change the person made: how to take it back, and how to do it again. `alone`: a step of
 *  its own (a text kept when its field is left: the click that left it is another action). `can`: asked
 *  before any part of the step runs. `place`: where it belongs, when that is not where the person is.
 *  Gives what takes the change off the steps again, for one that must not be taken back any more. */
export function remember(label: string, undo: () => void, redo: () => void, alone = false, can?: Part['can'], place = here): () => void {
  if (replaying) return () => undefined;
  const part: Part = { undo, redo, can };
  if (open?.place === place && !alone) open.parts.push(part);
  else {
    const step: Step = { label, parts: [part], place };
    done.push(step);
    open = alone ? null : step;
    if (done.filter((s) => s.place === place).length > MAX) done.splice(done.findIndex((s) => s.place === place), 1);
  }
  for (let i = undone.length - 1; i >= 0; i--) if (undone[i].place === place) undone.splice(i, 1);
  tell();
  return () => {
    for (const steps of [done, undone]) {
      const i = steps.findIndex((s) => s.parts.includes(part));
      if (i < 0) continue;
      steps[i].parts = steps[i].parts.filter((p) => p !== part);
      if (!steps[i].parts.length) steps.splice(i, 1);
    }
    tell();
  };
}

// A new press of a key or of the pointer is a new action: what comes then is a new step.
const close = () => void (open = null);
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
  const at = lastOf(from, here);
  const step = from[at];
  if (!step) return null;
  for (const part of step.parts) {
    const can = part.can?.(back) ?? 'yes';
    if (can === 'yes') continue;
    if (can === 'never') {
      from.splice(at, 1);
      tell();
    }
    return null;
  }
  from.splice(at, 1);
  return step;
}

/** One line at a time: each takes the place of the one before. */
const say = (text: string) => toast(text, false, { kind: 'undo' });

/** Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z: which of the two, or none. (Where the keyboard writes another
 *  alphabet the key says a letter of that one: then its place counts.) */
export function undoKey(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): 'undo' | 'redo' | null {
  if (e.altKey || !(e.ctrlKey || e.metaKey)) return null;
  const k = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code === 'KeyZ' ? 'z' : e.code === 'KeyY' ? 'y' : '';
  return k === 'z' ? (e.shiftKey ? 'redo' : 'undo') : k === 'y' ? 'redo' : null;
}

/** Take back the last step (Ctrl+Z). */
export function undo(): void {
  const step = take(done, true);
  if (!step) return;
  open = null;
  run(step, true);
  undone.push(step);
  tell();
  say(`Undone: ${step.label}`);
}

/** Do again the last step that was taken back (Ctrl+Y, Ctrl+Shift+Z). */
export function redo(): void {
  const step = take(undone, false);
  if (!step) return;
  open = null;
  run(step, false);
  done.push(step);
  tell();
  say(`Redone: ${step.label}`);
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
