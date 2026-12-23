import { Signal, useSignal } from '../../lib/signal';

/** The tasks whose sub-tasks are folded away on this device (1.64).
 *  Only a view: kept on the device, as the minimized meeting
 *  cards, and not a step of Undo. */
const KEY = 'bento.tasks.folded';
/** The newest ones are kept: a task of a week long past need not be remembered. */
const MAX = 400;

function read(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

const folded = new Signal<ReadonlySet<string>>(new Set(read()));

function keep(next: Set<string>): void {
  folded.set(next);
  try {
    localStorage.setItem(KEY, JSON.stringify([...next].slice(-MAX)));
  } catch {
    // Not kept: the fold still holds until the page is loaded again.
  }
}

export function toggleFold(id: string): void {
  const next = new Set(folded.value);
  if (!next.delete(id)) next.add(id);
  keep(next);
}

/** Collapse all or Expand all (1.72): these tasks folded, or all open. */
export function foldAll(ids: Iterable<string>, fold: boolean): void {
  const next = new Set(folded.value);
  for (const id of ids) {
    if (fold) next.add(id);
    else next.delete(id);
  }
  keep(next);
}

/** A task that gets a sub-task on this device (a drag, Tab) opens, so the sub-task shows. */
export function unfold(id: string | null | undefined): void {
  if (!id || !folded.value.has(id)) return;
  const next = new Set(folded.value);
  next.delete(id);
  keep(next);
}

export const useFolded = (): ReadonlySet<string> => useSignal(folded);
