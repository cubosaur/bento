import { mondayOf, todayIso, weekNumber } from './dates';
import { desktop, type WindowPlace } from './desktop';
import { onWindows, tellWindows } from './outbox';
import { pluginOf } from './plugins';
import { Signal, toast } from './signal';

/* Tabs and windows (the Windows app from 2.0). A window is one page of Bento that draws its own tabs;
 * a tab is a page of a plugin, with its own week and its own place in that page (the canvas that is
 * open, the month of Health). The same plugin can be open twice. A tab goes into another window, or
 * into a new one, by a drag (lib/tabMove.ts) or its menu; the windows hear each other through
 * lib/outbox.ts.
 *
 * What a window has is kept on this device (bento.tabs.<window>), so all windows come back at the
 * next start; the app keeps which windows there are, and where (desktop/src-tauri/src/tabs.rs).
 *
 * A browser and the phone have one tab that is not drawn: everything that asks for "the tab" works
 * there too. */

/** The view of an empty tab: it shows the pages to pick from (views/NewTab.tsx). */
export const EMPTY = 'new';

export interface Tab {
  id: string;
  /** The plugin whose page shows ('': the first one), "settings", or EMPTY. */
  view: string;
  /** The Monday of its week. Null: the week of today, also when that is another one by then. */
  start: string | null;
  /** Where it is in the page of its plugin (lib/plugins.tsx: place). */
  place?: unknown;
  /** What it says, as it was when it showed last. */
  title: string;
}

export interface Strip {
  tabs: Tab[];
  active: string;
}

/** The name of this window; '' where there are no tabs (a browser, the phone, an app before 2.0). */
export const WINDOW = desktop?.label ?? '';
export const hasTabs = !!WINDOW;

const VIEW_KEY = 'hq.view';
const keyOf = (label: string) => `bento.tabs.${label}`;
const CLOSED_KEY = 'bento.tabs.closed';
const FRONT_KEY = 'bento.tabs.front';

const newId = () => crypto.randomUUID().slice(0, 8);
export const newTab = (view: string, more: Partial<Tab> = {}): Tab => ({ id: newId(), view, start: null, title: '', ...more });

function parse(text: string | null): Strip | null {
  try {
    const s = JSON.parse(text || 'null') as Strip | null;
    if (!s || !Array.isArray(s.tabs)) return null;
    const tabs = s.tabs.filter((t) => t && typeof t.id === 'string' && typeof t.view === 'string').map((t) => ({ ...t, start: typeof t.start === 'string' ? t.start : null, title: typeof t.title === 'string' ? t.title : '' }));
    return tabs.length ? { tabs, active: tabs.some((t) => t.id === s.active) ? s.active : tabs[0].id } : null;
  } catch {
    return null;
  }
}

const read = <T>(key: string, none: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) || 'null') as T | null) ?? none;
  } catch {
    return none;
  }
};

function first(): Strip {
  const kept = hasTabs ? parse(localStorage.getItem(keyOf(WINDOW))) : null;
  if (kept) return kept;
  const t = newTab(localStorage.getItem(VIEW_KEY) ?? '');
  return { tabs: [t], active: t.id };
}

export const strip = new Signal<Strip>(first());
export const activeTab = (s: Strip = strip.value): Tab => s.tabs.find((t) => t.id === s.active) ?? s.tabs[0];

function keep(): void {
  if (hasTabs && !gone) localStorage.setItem(keyOf(WINDOW), JSON.stringify(strip.value));
}
/** This window closes and its tabs are elsewhere: nothing is kept of it. */
let gone = false;

const set = (s: Strip): void => {
  strip.set(s);
  keep();
};

/** What the tab that shows says (App.tsx), for when it does not show any more. */
let says = '';
export const nowSays = (title: string): void => void (says = title);

/** The tabs with the one that shows as it is now. */
function noted(): Tab[] {
  const now = activeTab();
  const place = pluginOf(now.view)?.place;
  return strip.value.tabs.map((t) => (t === now ? { ...t, title: says || t.title, ...(place ? { place: place.get() } : {}) } : t));
}

/** Show a tab: its plugin gets its place back. */
function open(tabs: Tab[], id: string): void {
  const next = tabs.find((t) => t.id === id) ?? tabs[0];
  const was = activeTab();
  if (next.id !== was.id) pluginOf(next.view)?.place?.set(next.place);
  set({ tabs, active: next.id });
}

/** The words of a tab that does not show. */
export function titleOf(t: Tab): string {
  if (t.view === EMPTY) return 'New tab';
  const p = pluginOf(t.view);
  if (p?.byWeek === true) return `${p.name} · Week ${weekNumber(t.start ?? mondayOf(todayIso()))}`;
  return t.title || p?.name || 'Settings';
}

export const patchTab = (change: Partial<Pick<Tab, 'view' | 'start'>>): void => {
  const now = activeTab();
  // (Picked in an empty tab, a page starts as in a new one: not on the canvas another tab has open.)
  if (now.view === EMPTY && change.view !== undefined) pluginOf(change.view)?.place?.set(undefined);
  set({ ...strip.value, tabs: strip.value.tabs.map((t) => (t === now ? { ...t, ...change } : t)) });
  if (change.view !== undefined) localStorage.setItem(VIEW_KEY, change.view);
};

export const showTab = (id: string): void => {
  if (id !== strip.value.active) open(noted(), id);
};
/** The next one (1) or the one before (-1), around the ends. */
export function stepTab(by: 1 | -1): void {
  const { tabs, active } = strip.value;
  const i = tabs.findIndex((t) => t.id === active);
  showTab(tabs[(i + by + tabs.length) % tabs.length].id);
}

/** Put tabs into this window. `at`: before the tab with this number; none: at the end. */
export function addTabs(more: Tab[], at?: number, show = more[0]?.id): void {
  if (!more.length) return;
  const tabs = noted();
  // (An id of its own: a tab can come back into a window that has it still.)
  const fresh = more.map((t) => (tabs.some((x) => x.id === t.id) ? { ...t, id: newId() } : t));
  tabs.splice(at ?? tabs.length, 0, ...fresh);
  open(tabs, fresh[Math.max(0, more.findIndex((t) => t.id === show))].id);
}

/** The +, Ctrl+T and a middle click on the free part of the title bar. */
export const addEmpty = (): void => addTabs([newTab(EMPTY)]);
/** A page in a tab at the end, behind the one that shows. */
export const addBehind = (view: string): void => set({ ...strip.value, tabs: [...strip.value.tabs, newTab(view)] });

export function duplicateTab(id: string): void {
  const tabs = noted();
  const i = tabs.findIndex((t) => t.id === id);
  if (i >= 0) addTabs([{ ...tabs[i], id: newId() }], i + 1);
}

/** Take a tab out of this window (never the only one). The one next to it shows. */
function take(id: string): { tab: Tab; at: number } {
  const tabs = noted();
  const at = tabs.findIndex((t) => t.id === id);
  const [tab] = tabs.splice(at, 1);
  open(tabs, strip.value.active === id ? tabs[Math.min(at, tabs.length - 1)].id : strip.value.active);
  return { tab, at };
}

/** To another place of this window, before the tab with this number. */
export function orderTab(id: string, before: number): void {
  const { tabs, active } = strip.value;
  const from = tabs.findIndex((t) => t.id === id);
  const to = before > from ? before - 1 : before;
  if (from < 0 || to === from) return;
  const next = [...tabs];
  next.splice(to, 0, ...next.splice(from, 1));
  set({ tabs: next, active });
}

// ---------- closed, and back ----------

interface Closed {
  window: string;
  /** The whole window, or one tab of it. */
  whole: boolean;
  strip: Strip;
  at: number;
  place: WindowPlace | null;
}
const MOST_CLOSED = 25;
const closed = (): Closed[] => read<Closed[]>(CLOSED_KEY, []).filter((c) => parse(JSON.stringify(c?.strip)));
const keepClosed = (c: Closed): void => localStorage.setItem(CLOSED_KEY, JSON.stringify([...closed(), c].slice(-MOST_CLOSED)));

export function closeTab(id: string): void {
  if (strip.value.tabs.length < 2) return leave?.();
  const { tab, at } = take(id);
  if (tab.view === EMPTY) return;
  keepClosed({ window: WINDOW, whole: false, strip: { tabs: [tab], active: tab.id }, at, place: null });
}

/** The last tab or window that was closed comes back. */
export async function reopen(): Promise<void> {
  const all = closed();
  const c = all.pop();
  if (!c) return;
  localStorage.setItem(CLOSED_KEY, JSON.stringify(all));
  if (c.whole) return void openWindow(c.strip, { place: c.place });
  if (c.window === WINDOW || !(await openNow()).includes(c.window)) return addTabs(c.strip.tabs, c.window === WINDOW ? Math.min(c.at, strip.value.tabs.length) : undefined);
  tellWindows('tabs', { to: c.window, kind: 'add', strip: c.strip, at: c.at });
}

// ---------- the windows ----------

/** The windows that are open, and when each was in front last. */
const front = (): Record<string, number> => read<Record<string, number>>(FRONT_KEY, {});
/** The windows that are open now: each holds a lock while it is (one that ended without a word too). */
const lockOf = (label: string) => `bento-tabs-${label}`;
async function openNow(): Promise<string[]> {
  const held = (await navigator.locks.query().catch(() => null))?.held ?? [];
  return held.map((l) => l.name ?? '').filter((n) => n.startsWith(lockOf(''))).map((n) => n.slice(lockOf('').length));
}
function noteFront(): void {
  localStorage.setItem(FRONT_KEY, JSON.stringify({ ...front(), [WINDOW]: Date.now() }));
}

/** A new window with these tabs. `at`: under the pointer (pixels of the screen, from the corner of
 *  this page). `place`: where it was. */
export async function openWindow(s: Strip, { at, place }: { at?: [number, number]; place?: WindowPlace | null } = {}): Promise<boolean> {
  const label = `w${newId()}`;
  localStorage.setItem(keyOf(label), JSON.stringify(s));
  try {
    await desktop?.newWindow?.(label, place ? { ...place, label } : null, at ?? null);
    return true;
  } catch {
    localStorage.removeItem(keyOf(label));
    toast('The window could not be opened.', true);
    return false;
  }
}

export const viewInWindow = (view: string, at?: [number, number]): void => {
  const t = newTab(view);
  void openWindow({ tabs: [t], active: t.id }, { at });
};

/** A tab of this window gets a window of its own. */
export async function tabToWindow(id: string, at?: [number, number]): Promise<void> {
  if (strip.value.tabs.length < 2) return;
  const { tab, at: was } = take(id);
  if (!(await openWindow({ tabs: [tab], active: tab.id }, { at }))) addTabs([tab], was);
}

/** A tab of this window (or, with its last one, the whole window) goes into another one. `x`:
 *  where in its title bar. */
export function tabToOther(id: string, label: string, x: number): void {
  const only = strip.value.tabs.length < 2;
  const tab = only ? noted()[0] : take(id).tab;
  tellWindows('tabs', { to: label, kind: 'drop', strip: { tabs: [tab], active: tab.id }, x } satisfies News);
  if (only) leave?.(true);
}
export const viewToOther = (view: string, label: string, x: number): void => {
  const t = newTab(view);
  tellWindows('tabs', { to: label, kind: 'drop', strip: { tabs: [t], active: t.id }, x } satisfies News);
};

// ---------- what windows tell each other ----------

type News =
  | { to: string; kind: 'add'; strip: Strip; at: number }
  | { to: string; kind: 'drop'; strip: Strip; x: number }
  | { to: string; kind: 'over'; x: number | null }
  | { to: ''; kind: 'closed'; tabs: number };

/** A tab is held over the title bar of this window, at this place of it (null: no more). */
export const tabOver = new Signal<number | null>(null);
/** The place of a tab for a point of the title bar (components/Tabs.tsx says it). */
let slot: (x: number) => number = () => strip.value.tabs.length;
export const tabSlot = (x: number): number => slot(x);
export const slotIs = (fn: (x: number) => number): void => void (slot = fn);
export const tellOver = (label: string, x: number | null): void => tellWindows('tabs', { to: label, kind: 'over', x } satisfies News);

/** How this window closes (lib/desktop.ts). `moved`: its tab is in another one already. */
let leave: ((moved?: boolean) => void) | null = null;
export const leaveIs = (fn: (moved?: boolean) => void): void => void (leave = fn);

/** This window closes. `one`: others stay, so its tabs can be brought back; else it comes back at the
 *  next start by itself. */
export async function closing(how: 'one' | 'all' | 'moved'): Promise<void> {
  if (!hasTabs) return;
  const s = { ...strip.value, tabs: noted() };
  const { [WINDOW]: _, ...rest } = front();
  localStorage.setItem(FRONT_KEY, JSON.stringify(rest));
  if (how === 'all') return set(s);
  if (how === 'one') {
    keepClosed({ window: WINDOW, whole: true, strip: s, at: 0, place: (await desktop?.place?.().catch(() => null)) ?? null });
    tellWindows('tabs', { to: '', kind: 'closed', tabs: s.tabs.length } satisfies News);
  }
  gone = true;
  localStorage.removeItem(keyOf(WINDOW));
}

/** Called once, when the plugins are there (main.tsx). */
export function initTabs(): void {
  if (!hasTabs) return;
  // The plugin that shows first gets its place (after a restart).
  const now = activeTab();
  if (now.place !== undefined) pluginOf(now.view)?.place?.set(now.place);
  keep();
  noteFront();
  window.addEventListener('focus', noteFront);
  // (The place of the tab that shows changes without a word: it is kept when the window is left.)
  const note = () => !gone && set({ ...strip.value, tabs: noted() });
  window.addEventListener('blur', note);
  window.addEventListener('pagehide', note);
  void navigator.locks.request(lockOf(WINDOW), () => new Promise<never>(() => {}));
  onWindows('tabs', async (data) => {
    const n = data as News;
    if (n.kind === 'closed') {
      // The window that was in front last says it.
      const open = await openNow();
      const all = Object.entries(front()).filter(([w]) => open.includes(w)).sort((a, b) => b[1] - a[1]);
      if (all[0]?.[0] !== WINDOW) return;
      return toast(`Window closed${n.tabs > 1 ? `, ${n.tabs} tabs` : ''}`, false, { kind: 'tabs', ms: 6000, action: { label: 'Reopen', run: () => void reopen() } });
    }
    if (n.to !== WINDOW) return;
    if (n.kind === 'over') return tabOver.set(n.x);
    tabOver.set(null);
    addTabs(n.strip.tabs, n.kind === 'drop' ? slot(n.x) : Math.min(n.at, strip.value.tabs.length), n.strip.active);
    void desktop?.focus?.().catch(() => undefined);
  });
  // The app moves a window that is held by its only tab, and says where it is (tabs.rs: watch_move).
  window.addEventListener('hq-tab-over', (e) => tabOver.set((e as CustomEvent<number | null>).detail));
  window.addEventListener('hq-tab-join', (e) => {
    const { label, x } = (e as CustomEvent<{ label: string; x: number }>).detail;
    if (strip.value.tabs.length === 1) tabToOther(strip.value.tabs[0].id, label, x);
  });
}

