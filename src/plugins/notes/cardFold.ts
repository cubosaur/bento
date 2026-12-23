import { Signal, useSignal } from '../../lib/signal';

/** The cards of the weekly notes that are folded on this device (1.69). Only a view: kept on the
 *  device, as the folded tasks and the minimized meeting cards, and not a step of Undo. */
const KEY = 'bento.weeknotes.folded';
/** Until 1.72 the key of the minimized meeting cards (NotesView) was used here too, and each side
 *  wrote over what the other kept: read once, for the cards that were folded then. */
const OLD_KEY = 'bento.notes.folded';
/** The newest ones are kept: a card of a week long past need not be remembered. */
const MAX = 300;

function read(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY) ?? '[]');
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

export function toggleCardFold(id: string): void {
  const next = new Set(folded.value);
  if (!next.delete(id)) next.add(id);
  keep(next);
}

/** Collapse all or Expand all (1.72): these cards folded, or all open. */
export function foldCards(ids: Iterable<string>, fold: boolean): void {
  const next = new Set(folded.value);
  for (const id of ids) {
    if (fold) next.add(id);
    else next.delete(id);
  }
  keep(next);
}

export const useFoldedCards = (): ReadonlySet<string> => useSignal(folded);
