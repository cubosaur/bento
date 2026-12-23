import { hasKept, share, synced } from '../../lib/prefs';
import { Signal } from '../../lib/signal';

/* The choices of Fitness that are kept on this device: the view and the layout that were open
 * last, how far back the trends go (the page's own, each device its own), and what shows
 * (Settings, Plugins, Fitness: one for all devices since 1.114, lib/prefs.ts "fitness.hidden"). */

export type View = 'day' | 'week' | 'trends';
/** The day as cards, or as one line of time. */
export type Layout = 'cards' | 'line';
export type Range = 28 | 91 | 364;
/** What can be put away: each measure is in one of them (measures.ts). */
export type Group = 'sleep' | 'heart' | 'energy' | 'moves' | 'body';
export const GROUPS: Group[] = ['sleep', 'heart', 'energy', 'moves', 'body'];

export interface FitnessPrefs {
  view: View;
  layout: Layout;
  range: Range;
  hidden: Group[];
}

const KEY = 'bento.fitness';
const START: FitnessPrefs = { view: 'day', layout: 'cards', range: 28, hidden: [] };

function read(): FitnessPrefs {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<FitnessPrefs> | null;
    if (!kept || typeof kept !== 'object') return START;
    return {
      view: kept.view === 'week' || kept.view === 'trends' ? kept.view : 'day',
      layout: kept.layout === 'line' ? 'line' : 'cards',
      range: kept.range === 91 || kept.range === 364 ? kept.range : 28,
      hidden: Array.isArray(kept.hidden) ? GROUPS.filter((g) => kept.hidden!.includes(g)) : [],
    };
  } catch {
    return START;
  }
}

export const prefs = new Signal<FitnessPrefs>(read());
/** Day and Week are the page of a week (the arrows, "Week 51"); Trends is not. */
export const byWeek = new Signal(prefs.value.view !== 'trends');

function keep(change: Partial<FitnessPrefs>): void {
  prefs.set({ ...prefs.value, ...change });
  byWeek.set(prefs.value.view !== 'trends');
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs.value));
  } catch {
    /* no storage: the choice holds until the page is closed */
  }
}

synced<Group[]>({
  name: 'fitness.hidden',
  get: () => prefs.value.hidden,
  apply: (hidden) => keep({ hidden }),
  // Known groups only, and one stays on.
  parse: (v) => (Array.isArray(v) && v.every((g) => GROUPS.includes(g as Group)) && v.length < GROUPS.length ? GROUPS.filter((g) => v.includes(g)) : undefined),
  stored: () => hasKept(KEY),
});

export function setPrefs(change: Partial<FitnessPrefs>): void {
  keep(change);
  if (change.hidden) share('fitness.hidden');
}
