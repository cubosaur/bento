import { Signal, useSignal } from '../../lib/signal';

/** The categories of the Tags page that are folded on this device:
 *  a folded card is only its head. Only
 *  a view, as the folded tasks and cards: kept on the device, and not a step of Undo. It is for
 *  the page alone; the toggle of the sub-tags (lib/tags.ts) hides them everywhere. */
const KEY = 'bento.tags.folded';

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
    localStorage.setItem(KEY, JSON.stringify([...next]));
  } catch {
    // Not kept: the fold still holds until the page is loaded again.
  }
}

export function toggleCatFold(id: string): void {
  const next = new Set(folded.value);
  if (!next.delete(id)) next.add(id);
  keep(next);
}

/** A category opens: something new shows in it (a new tag, a tag dropped into it). */
export function openCat(id: string): void {
  if (!folded.value.has(id)) return;
  const next = new Set(folded.value);
  next.delete(id);
  keep(next);
}

export const useFoldedCats = (): ReadonlySet<string> => useSignal(folded);
