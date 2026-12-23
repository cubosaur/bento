// The tag a task gets by itself (version 1.16), and a meeting of an import from Teams (1.25).
//
// Bento remembers which tag the tasks with a name have: "Gym" had the tag Personal, so the next
// "Gym" gets it too. The memory is the tasks themselves: the Worker sends the names of the
// tagged tasks with /api/boot (the newest first), and what is tagged on this device is added as
// it happens. A name that is not known gets the tag of a name that is nearly the same.

import type { Role } from './api';
import { bootSignal } from './boot';
import { Signal } from './signal';

export interface TagHint {
  text: string;
  tagId: string;
}

/** The names of the tagged tasks, the newest first. */
export const tagHints = new Signal<TagHint[]>([]);
bootSignal('hints', tagHints, { hints: true });

/** Words that say nothing about what a task is. */
const SMALL = new Set(['a', 'an', 'the', 'and', 'or', 'for', 'with', 'to', 'of', 'on', 'in', 'at', 'my', 'from', 'about']);

const clean = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();
/** The words of a name that count: not the small words, and not numbers ("Walk 30 min" is a walk). */
const words = (text: string) => new Set(clean(text).match(/[\p{L}\d]+/gu)?.filter((w) => !SMALL.has(w) && !/^\d+$/.test(w)) ?? []);
/** "[Atlas] Check the texts": the mark in brackets at the start says what the task belongs to. */
const mark = (text: string) => clean(text).match(/^\[([^\]]{1,24})\]/)?.[1] ?? null;

/** A task has this tag now: the next task with that name gets it. */
export function learnTag(text: string, tagId: string | null): void {
  const key = clean(text);
  if (!key || !tagId) return;
  const first = tagHints.value[0];
  if (first && clean(first.text) === key && first.tagId === tagId) return;
  tagHints.set([{ text, tagId }, ...tagHints.value.filter((h) => clean(h.text) !== key)].slice(0, 1500));
}

/** The tag for a new task with this name: the tag of the last task with the same name, else of
 *  one with the same mark in brackets, else of the name that shares the most of its words: at
 *  least half of the words of both together, or all the words of the shorter one when both
 *  names are short ("Run" and "Run with Alex"). `known`: is this tag still there? */
export function suggestTag(text: string, known: (tagId: string) => boolean, sameOnly = false): string | null {
  return nearest(
    text,
    tagHints.value.filter((h) => known(h.tagId)).map((h) => ({ text: h.text, value: h.tagId })),
    sameOnly,
  );
}

// ---------- participation (version 1.26) ----------

/** The names of the events with a participation, the newest first (/api/boot: roleHints), and
 *  what was set on this device since. */
export const roleHints = new Signal<{ text: string; role: Role }[]>([]);
bootSignal('roleHints', roleHints, { hints: true });

/** An event has this participation now: the next one with that name gets it. */
export function learnRole(text: string, role: Role | null): void {
  const key = clean(text);
  if (!key || !role) return;
  const first = roleHints.value[0];
  if (first && clean(first.text) === key && first.role === role) return;
  roleHints.set([{ text, role }, ...roleHints.value.filter((h) => clean(h.text) !== key)].slice(0, 1500));
}

/** The participation of the last event with this name, else of one with nearly that name. */
export function suggestRole(text: string): Role | null {
  return nearest(
    text,
    roleHints.value.map((h) => ({ text: h.text, value: h.role })),
    false,
  );
}

/** The value of the same name, else of the same mark in brackets, else of the name that shares
 *  the most words (see suggestTag). */
function nearest<T>(text: string, hints: { text: string; value: T }[], sameOnly: boolean): T | null {
  const key = clean(text);
  if (!key) return null;
  const same = hints.find((h) => clean(h.text) === key);
  if (same) return same.value;
  const m = mark(text);
  if (m) {
    const marked = hints.find((h) => mark(h.text) === m);
    if (marked) return marked.value;
  }
  // (Only a name that is the same, or has the same mark: src/plugins/calendar/teamsImport.ts asks this first.)
  if (sameOnly) return null;
  const mine = words(text);
  if (!mine.size) return null;
  let best: T | null = null;
  let score = 0;
  for (const h of hints) {
    const theirs = words(h.text);
    let shared = 0;
    for (const w of mine) if (theirs.has(w)) shared++;
    if (!shared) continue;
    const s = shared / (mine.size + theirs.size - shared);
    const near = s >= 0.5 || (shared === Math.min(mine.size, theirs.size) && Math.max(mine.size, theirs.size) <= 3);
    // The newest of equally good names wins (the list is newest first).
    if (near && s > score) {
      score = s;
      best = h.value;
    }
  }
  return best;
}
