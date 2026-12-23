// The widgets on the home screen of the phone (version 1.49; Widgets.kt).
//
// A widget is drawn by Android, not by this page, and it shows while Bento is closed. It gets
// what it shows from the page: the tasks and the meetings of today and the six days after it, as
// the page of the week has them (the same order, colours and participation), in one text
// (`snapshot`). The app keeps that text and draws from it.
//
// The page that tells is the page in the window of the app (through `bentoAndroid.widget`) or,
// while the app is closed, the same page loaded without a window for a moment
// (`window.bentoWidget`, android: WidgetSync.kt). Both do the same here: read the week, the
// events and the calendars again, do what was ticked in a widget (the ticks wait in the app
// until a page took them and saved them), and say what there is now. So a tick from a widget
// goes the way of a tick on the page (`setItemState`: the sub-tasks and the task above follow),
// and nothing of the rules of Bento is written a second time for Android.

import { android } from './android';
import type { CalEvent, Item } from './api';
import { addDays, mondayOf, todayIso } from './dates';
import { ask as offer, pluginPrefs } from './plugins';
import { canLeave, saveState } from './saver';
import { buildTree, liveTags, tagsSignal } from './tags';

// What the widgets show comes from the plugins that have it (lib/plugins.tsx: offers). A plugin
// that is off offers nothing: its part of the widgets is empty.
declare module './plugins' {
  interface Services {
    /** The tasks, for the widgets of the phone. */
    'widget.tasks': {
      /** The tasks of a day as this device has them; null: its week is not here yet. */
      on: (day: string) => Item[] | null;
      /** Make a week right, quietly: asks the server unless its answer is younger than `maxAge` ms. */
      fresh: (week: string, maxAge: number) => Promise<void>;
      /** A tick in a widget: done or open again, as a tick on the page. */
      tick: (id: string, done: boolean) => void;
      /** Tells when a task changed. */
      watch: (fn: () => void) => () => void;
    };
    /** The meetings, for the widgets of the phone. */
    'widget.meetings': {
      /** The events of a day, in the order of the page. */
      on: (day: string) => CalEvent[];
      /** Read them again, quietly. */
      fresh: (today: string) => Promise<void>;
      watch: (fn: () => void) => () => void;
    };
  }
}

declare global {
  interface Window {
    /** The page without a window (WidgetSync.kt): what it tells the app. */
    bentoWidget?: { call(op: string, data: string): string };
    /** The app asks the page in its window to do what `sync` does (WidgetSync.kt). */
    __bentoWidgetSync?: () => boolean;
  }
}

/** Today and this many days after it, so a widget is right after midnight too. */
const DAYS = 7;

const hidden = window.bentoWidget;
const app = android?.widget;
const ask: ((op: string, data?: string) => Promise<string>) | undefined = hidden ? (op, data = '') => Promise.resolve(hidden.call(op, data)) : app ? (op, data = '') => app(op, data) : undefined;

/** This page tells the widgets (the Android app from 1.49 on). */
export const hasWidgets = !!ask;

/** What the widgets show; null: the week of today is not here yet. */
function snapshot(): string | null {
  const tasks = offer('widget.tasks');
  const meetings = offer('widget.meetings');
  const today = todayIso();
  const tree = buildTree(liveTags());
  // The tasks of a day in the order of the page (WeekView: DayRow): by category, then by hand.
  const categories = tree.kids(null);
  const place = (tagId: string | null) => {
    const root = tagId ? tree.path(tagId)[0] : undefined;
    const at = root ? categories.findIndex((c) => c.id === root.id) : -1;
    return at < 0 ? categories.length : at;
  };
  const days = [];
  for (let n = 0; n < DAYS; n++) {
    const day = addDays(today, n);
    const items = tasks ? tasks.on(day) : [];
    if (!items) {
      if (n === 0) return null;
      break;
    }
    days.push({
      day,
      // The tasks at the top (a dropped one does not show); their sub-tasks follow their tick.
      tasks: items
        .filter((i) => !i.parentId && i.state !== 'dropped')
        .sort((a, b) => place(a.tagId) - place(b.tagId) || a.sort - b.sort)
        .map((i) => ({ id: i.id, text: i.text, done: i.state === 'done', color: tree.color(i.tagId) })),
      meet: (meetings?.on(day) ?? []).map((e) => ({ title: e.title || 'Event', start: e.start, end: e.end, color: tree.color(e.tagId), role: e.role ?? null })),
    });
  }
  return JSON.stringify({ v: 1, days });
}

let last = '';
let timer = 0;

function tell(): void {
  window.clearTimeout(timer);
  timer = 0;
  const text = snapshot();
  if (!ask || text === null || text === last) return;
  last = text;
  ask('put', text).catch(() => (last = ''));
}

/** Something the widgets show changed: tell them a moment later. */
const soon = (): void => {
  if (!timer) timer = window.setTimeout(tell, 400);
};

let bootDone: () => void = () => undefined;
const booted = new Promise<void>((done) => (bootDone = done));
/** The server said who is signed in, the tags and the calendars (App.tsx), or could not be reached. */
export const widgetBooted = (): void => bootDone();

const pause = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

interface Tick {
  id: string;
  done: boolean;
  /** When it was ticked: the app takes back exactly the ticks the page did. */
  t: number;
}

let syncing: Promise<void> | null = null;

/** Read again what the widgets show, do the ticks that wait in the app, and tell the widgets. */
function sync(): Promise<void> {
  if (!ask) return Promise.resolve();
  return (syncing ??= (async () => {
    let ok = true;
    try {
      const ticks = JSON.parse((await ask('ticks')) || '[]') as Tick[];
      await Promise.race([booted, pause(10_000)]);
      const today = todayIso();
      const end = mondayOf(addDays(today, DAYS - 1));
      const tasks = offer('widget.tasks');
      await Promise.all([
        tasks?.fresh(mondayOf(today), 20_000),
        offer('widget.meetings')?.fresh(today),
        // The days after Sunday are in the next week.
        tasks && end !== mondayOf(today) ? tasks.fresh(end, 10 * 60_000).catch(() => undefined) : null,
      ]);
      if (ticks.length) {
        // (Without tasks, the plugin of the week is off: the ticks have nothing to tick.)
        for (const tick of ticks) tasks?.tick(tick.id, tick.done);
        // The ticks are saved (not saveAll: it would close a field that is typed in).
        const until = Date.now() + 10_000;
        await pause(50);
        while (saveState.value.kind === 'saving' && Date.now() < until) await pause(50);
        if (canLeave()) await ask('done', JSON.stringify(ticks.map((t) => t.t)));
        else ok = false;
      }
      tell();
    } catch {
      ok = false;
    }
    await ask('synced', ok ? 'ok' : 'failed').catch(() => undefined);
  })().finally(() => {
    syncing = null;
  }));
}

/** Start to tell the widgets (main.tsx). */
export function initWidget(): void {
  if (!ask) return;
  // What the plugins that are on have for the widgets; again when one is turned on or off.
  let watching: (() => void)[] = [];
  const watch = () => {
    for (const off of watching) off();
    watching = [offer('widget.tasks')?.watch(soon), offer('widget.meetings')?.watch(soon)].filter((off): off is () => void => !!off);
    soon();
  };
  watch();
  pluginPrefs.subscribe(watch);
  tagsSignal.subscribe(soon);
  // A page that stays open sees the day change.
  window.setInterval(soon, 10 * 60_000);
  window.__bentoWidgetSync = () => {
    void sync();
    return true;
  };
  // The page without a window is there for this only. The page of the app: at its start and when
  // it comes back in view, so a tick from the home screen shows at once.
  void sync();
  if (!hidden) document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void sync());
}
