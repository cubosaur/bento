import type { ComponentType } from 'react';
import type { PluginPrefs } from './api';
import { bootList } from './boot';
import { own, queue } from './outbox';
import { Signal, useSignal } from './signal';
import { remember } from './undo';

/* Plugins: each tab of Bento is one (src/plugins/<id>/, listed in src/plugins/index.ts).
 *
 * A plugin is its page (a tab of the sidebar), its settings (Settings,
 * Plugins), and what it adds to other places (`adds`: a place of the shell or of another page,
 * `offers`: something other parts can ask for). The person turns a plugin off and puts the tabs
 * in order in Settings; both are kept at Cloudflare for all devices (`plugins` of /api/boot).
 *
 * A plugin that is off is not asked: its tab and its settings are gone, what it adds is not
 * drawn, what it offers is not there, and what `start` began is stopped. Nothing of it is
 * deleted: its settings on this device and its data at Cloudflare are there when it comes back.
 *
 * The shell (App.tsx, views/SettingsView.tsx) and what all share (lib/, components/) know no
 * plugin by name, and a plugin imports nothing from another plugin: they meet in a place
 * (`Slots`) or an offer (`Services`). scripts/check-plugins.mjs holds the build to that. */

/** What the page of a plugin gets from the shell. */
export interface PageProps {
  /** One column: a phone, or a very narrow window. */
  mobile: boolean;
  /** A phone: the head of the page is one bar with room for two buttons at each side of the title
   *  (three where one of them is a lock). Else it is the first line of the page. */
  bar: boolean;
  /** The Monday of the week that shows, and a way to show another one. */
  start: string;
  setStart: (week: string) => void;
  /** Open the page of a plugin (its id). */
  go: (id: string) => void;
}

/** The places where a plugin can add something: the name of the place and what the thing drawn
 *  there gets. The shell has the first ones; a plugin that has a place on its page adds a line
 *  (`declare module '../../lib/plugins'`), and draws it with <Slot name="…" />. */
export interface Slots {
  /** The title bar, before the save dot. */
  titlebar: { go: (id: string) => void };
  /** Over every page: a dialog that any page can ask for. */
  overlay: object;
}

/** What a plugin can offer to the others, by name. Who asks for a thing says here what it is
 *  (`declare module`), and a plugin that has it puts it into `offers`. */
export interface Services {
  /** Tags exist (lib/tags.ts): without the plugin that offers this, nothing has a tag. */
  tags: true;
  /** A new task on a day, at its end (words of a meeting note that become a task). Gives its id. */
  'tasks.add': (day: string, text: string, tagId: string | null) => string;
}

export interface Plugin {
  /** Letters, digits, "-" and "_"; never changed once people have it (their order is kept by it). */
  id: string;
  /** The name of its tab and of its page. */
  name: string;
  /** An icon of components/Icon.tsx. */
  icon: string;
  /** One line that says what it is (Settings, Plugins). */
  text: string;
  /** Who made it. */
  author: string;
  page: ComponentType<PageProps>;
  /** A small drawing of its page, without any data: what a new tab shows with "Pages" (the inside of
   *  an svg of 160 x 100, made of the parts of components/PagePicture.tsx). None: its icon. */
  picture?: ComponentType;
  /** Its page is the page of a week: the title says which, and the head has the arrows. A
   *  signal: only while it is true (the meeting notes, while they are grouped by week). */
  byWeek?: boolean | Signal<boolean>;
  /** The loading screen stays until its page said `pageShown()` (when Bento starts on it). */
  waits?: boolean;
  /** What stands after its name in the title, after a dot (a page that goes by the month, not the
   *  week: "Health · December 2026"). `inTab`: in the title bar of a window, where it is only
   *  words; in the bar of a phone it can be a button (the canvas that is open: its menu). */
  title?: ComponentType<PageProps & { inTab: boolean }>;
  /** What stands at the left of the first line of its page (Fitness: Day, Week, Trends), in the
   *  place of the month; in the bar of a phone right of the menu button: one button at most. */
  lead?: ComponentType<PageProps>;
  /** Buttons at the right end of the first line of its page (on a phone: of the bar), before the
   *  arrows of the week. */
  head?: ComponentType<PageProps>;
  /** Its page has a first line of its own, with room for the arrows at its right end (Notes: the
   *  heading of the weekly notes). Not in one column. */
  ownLine?: boolean;
  /** Where a tab is inside its page (the canvas that is open, the month): a tab that shows again
   *  gets it back (lib/tabs.ts). `set(undefined)`: a new tab. */
  place?: { get: () => unknown; set: (place: unknown) => void };
  /** Its settings: each a card (components/SettingsKit.tsx: SetCard). */
  settings?: ComponentType[];
  /** What it tells at a time (a notification before an event, a reminder to write): each a
   *  SetCard, under its name in Settings, Notifications. */
  notifications?: ComponentType[];
  /** A small mark at the end of its tab in the sidebar (the journal: its lock, closed or open).
   *  It stands over the tab: a click on a mark that is no button is a click on the tab, and a
   *  button in it is its own (the open lock locks the journal from any page). */
  mark?: ComponentType;
  adds?: { [K in keyof Slots]?: ComponentType<Slots[K]> };
  offers?: Partial<Services>;
  /** Called when the plugin is on (at the start of Bento, or when it is turned on); what it
   *  gives back is called when the plugin is turned off. */
  start?: () => void | (() => void);
  /** Something outside the page asks to open a thing by a word (a widget of the phone: 'add',
   *  'calendar'). True: this plugin has it; its page shows, and `opened` is told the word. */
  opens?: (what: string) => boolean;
  opened?: (what: string) => void;
}

// ---------- which are on, and their order ----------

const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[\w-]{1,40}$/.test(x)))].slice(0, 200) : []);

/** The order of the tabs and the plugins that are off, as kept for all devices. A plugin that
 *  is in neither is on, after the ones of `order`. */
export const pluginPrefs = new Signal<PluginPrefs>({ order: [], off: [] });

bootList<PluginPrefs>({
  key: 'plugins',
  get: () => pluginPrefs.value,
  set: (v) => pluginPrefs.set({ order: ids(v?.order), off: ids(v?.off) }),
  watch: pluginPrefs.subscribe,
  unsaved: 'map:plugins',
  empty: (v) => !v.order.length && !v.off.length,
});

own('map:plugins', { apply: (_, v) => pluginPrefs.set({ order: ids((v as PluginPrefs).order), off: ids((v as PluginPrefs).off) }) });

let all: Plugin[] = [];
const registered = new Signal(0);

export interface Listed {
  /** Every plugin of this Bento, in the order of the person. */
  list: Plugin[];
  /** The ones that are on. */
  shown: Plugin[];
}

let memo: { prefs: PluginPrefs; all: Plugin[]; out: Listed } | null = null;

/** The plugins, outside a component. */
export const pluginOf = (id: string): Plugin | undefined => (id ? all.find((p) => p.id === id) : plugins().shown[0]);

export function plugins(): Listed {
  const prefs = pluginPrefs.value;
  if (memo && memo.prefs === prefs && memo.all === all) return memo.out;
  const placed = prefs.order.flatMap((id) => all.find((p) => p.id === id) ?? []);
  const list = [...placed, ...all.filter((p) => !placed.includes(p))];
  // (One stays on, whatever was kept.)
  const on = list.filter((p) => !prefs.off.includes(p.id));
  const out = { list, shown: on.length ? on : list.slice(0, 1) };
  memo = { prefs, all, out };
  return out;
}

export function usePlugins(): Listed {
  useSignal(pluginPrefs);
  useSignal(registered);
  return plugins();
}

export const isOn = (id: string): boolean => plugins().shown.some((p) => p.id === id);

function change(next: PluginPrefs): void {
  const was = pluginPrefs.value;
  pluginPrefs.set(next);
  void queue('map:plugins', { path: '/api/plugins', body: next, before: was, both: ['off'] });
}

/** Turn a plugin on or off. False: it is the last one that is on, and it stays. */
export function setPluginOn(id: string, on: boolean): boolean {
  const { shown } = plugins();
  if (!on && shown.length === 1 && shown[0].id === id) return false;
  const prefs = pluginPrefs.value;
  const off = prefs.off.filter((x) => x !== id);
  change({ order: prefs.order, off: on ? off : [...off, id] });
  return true;
}

/** Put a plugin before another one (null: last). */
export function placePlugin(id: string, beforeId: string | null): void {
  const order = plugins()
    .list.map((p) => p.id)
    .filter((x) => x !== id);
  const at = beforeId ? order.indexOf(beforeId) : -1;
  order.splice(at < 0 ? order.length : at, 0, id);
  const was = plugins().list.map((p) => p.id);
  if (order.join() === was.join()) return;
  setOrder(order);
  // (A tab is dragged where the person works, so it can be moved by mistake: 1.116.)
  remember('move tab', () => setOrder(was), () => setOrder(order));
}

/** The order of the plugins of this Bento. (One it does not have keeps its place in what is kept:
 *  another device may have it.) */
function setOrder(order: string[]): void {
  const prefs = pluginPrefs.value;
  change({ order: [...order, ...prefs.order.filter((x) => !order.includes(x))], off: prefs.off });
}

/** One place up (-1) or down (1). */
export function movePlugin(id: string, by: -1 | 1): void {
  const order = plugins().list.map((p) => p.id);
  const to = order.indexOf(id) + by;
  if (to < 0 || to >= order.length) return;
  placePlugin(id, by < 0 ? order[to] : (order[to + 1] ?? null));
}

// ---------- what a plugin starts ----------

const running = new Map<string, (() => void) | undefined>();

function sync(): void {
  for (const p of all) {
    const on = isOn(p.id);
    if (on && !running.has(p.id)) running.set(p.id, p.start?.() ?? undefined);
    else if (!on && running.has(p.id)) {
      running.get(p.id)?.();
      running.delete(p.id);
    }
  }
}
pluginPrefs.subscribe(sync);

/** The plugins of this Bento (src/plugins/index.ts, before the page is drawn). */
export function registerPlugins(list: Plugin[]): void {
  all = list;
  registered.set(registered.value + 1);
  sync();
}

// ---------- places and offers ----------

/** A place where plugins add something: what each plugin that is on has for it, in their order. */
export function Slot<K extends keyof Slots>(props: { name: K } & Slots[K]) {
  const { shown } = usePlugins();
  const { name, ...rest } = props;
  return (
    <>
      {shown.map((p) => {
        const Part = p.adds?.[name] as ComponentType<object> | undefined;
        return Part ? <Part key={p.id} {...rest} /> : null;
      })}
    </>
  );
}

/** What a plugin that is on offers under this name (undefined: none does). */
export function ask<K extends keyof Services>(name: K): Services[K] | undefined {
  for (const p of plugins().shown) {
    const offer = p.offers?.[name];
    if (offer !== undefined) return offer;
  }
  return undefined;
}

/** The same in a component: it is drawn again when a plugin is turned on or off. */
export function useService<K extends keyof Services>(name: K): Services[K] | undefined {
  usePlugins();
  return ask(name);
}

// ---------- the loading screen ----------

/** The page of a plugin with `waits` has what it shows (the week is there). */
export const shownPage = new Signal(false);
export const pageShown = (): void => shownPage.set(true);
