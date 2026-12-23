import type { CalEvent } from '../../lib/api';
import { addDays, fmtTime, fromIso, toIso } from '../../lib/dates';
import { desktop } from '../../lib/desktop';
import { canTell, notify as send, oneOfAll, whenBack } from '../../lib/notify';
import { hasKept, syncedFields } from '../../lib/prefs';
import { calendars, feedState, feedVersion, googleEvents, readCalendars } from './gcal';
import { Signal } from '../../lib/signal';
import { ownEventsOn, refreshEvents } from './events';

/* A notification before an event starts (version 1.23).
 *
 * The page looks every twenty seconds at the events with a time of today (its own and those of
 * the linked Google calendars) and tells once about each one that starts within the minutes
 * picked in Settings, Calendars (Alert time; since 1.62 one or several, as 5 and 15 minutes: each
 * one tells once, and the first that is due tells for all that are due). In the Windows app that is a message of Windows
 * (desktop/src-tauri/src/main.rs: notify), in a browser a notification of the browser, and where
 * neither is possible a line in Bento itself (lib/notify.ts, shared with the other plugins that tell). The options are one for all devices
 * since 1.114 (lib/prefs.ts); what was told is kept on this device. With "Keep running when closed" the page lives in the tray and tells from there; it
 * reads the events again by itself, since nobody looks at the page for hours. */

export interface RemindPrefs {
  on: boolean;
  /** Minutes before the start (0: at the start): one or more, the smallest first (1.62). */
  leads: number[];
}

/** The minutes to pick from. */
export const LEADS = [0, 5, 10, 15, 30];

const KEY = 'bento.remind';
const SENT_KEY = 'bento.reminded';
const TICK_MS = 20_000;
/** An event that started this long ago is still told (the page may have slept a moment). */
const LATE_MS = 2 * 60_000;
/** Out of view, the events are read again this often. */
const FRESH_MS = 10 * 60_000;

/** The alert times as kept: known ones only, each once, the smallest first. */
const tidy = (list: number[]) => [...new Set(list.filter((m) => LEADS.includes(m)))].sort((a, b) => a - b);

// On in the Windows app; a browser has to be asked first (Settings).
const START: RemindPrefs = { on: !!desktop?.notify, leads: [10] };

/** The options as kept (before 1.62 one time was kept as `lead`). */
function tidyPrefs(kept: (Partial<RemindPrefs> & { lead?: number }) | null): RemindPrefs {
  if (!kept || typeof kept !== 'object') return START;
  const leads = tidy(Array.isArray(kept.leads) ? kept.leads : typeof kept.lead === 'number' ? [kept.lead] : []);
  return { on: typeof kept.on === 'boolean' ? kept.on : START.on, leads: leads.length ? leads : START.leads };
}

function readPrefs(): RemindPrefs {
  try {
    return tidyPrefs(JSON.parse(localStorage.getItem(KEY) || 'null') as (Partial<RemindPrefs> & { lead?: number }) | null);
  } catch {
    return START;
  }
}

export const remindPrefs = new Signal<RemindPrefs>(readPrefs());

function keepRemind(change: Partial<RemindPrefs>): void {
  const next = { ...remindPrefs.value, ...change };
  const leads = tidy(next.leads);
  remindPrefs.set({ ...next, leads: leads.length ? leads : remindPrefs.value.leads });
  try {
    // `lead` too: a page before 1.62 (an app that was not updated yet) reads that one.
    localStorage.setItem(KEY, JSON.stringify({ ...remindPrefs.value, lead: Math.max(...remindPrefs.value.leads) }));
  } catch {
    /* no storage: the choice holds until the page is closed */
  }
  check();
}

export function setRemind(change: Partial<RemindPrefs>): void {
  keepRemind(change);
  shareRemind(change);
}

/** What a notification says under the title of the event: "In 10 minutes · 14:00–14:30 · Room 2". */
function words(minutes: number, start: number, end: number | null, location: string): string {
  const when = minutes <= 0 ? 'Now' : minutes === 1 ? 'In 1 minute' : `In ${minutes} minutes`;
  const time = end !== null && end > start ? `${fmtTime(start)}–${fmtTime(end)}` : fmtTime(start);
  // A place, not the long address of a call.
  const place = location.trim();
  return [when, time, ...(place && place.length <= 60 && !/^https?:/i.test(place) ? [place] : [])].join(' · ');
}

/** A notification as an event gives it, with the earliest alert time picked now (Settings: Send a test). */
export function sendTest(): void {
  const lead = Math.max(...remindPrefs.value.leads);
  const now = new Date();
  const start = (now.getHours() * 60 + now.getMinutes() + lead) % 1440;
  send('Test event', words(lead, start, start + 30, ''));
}

// ---------- which events were told ----------

/** "<day>|<id of the event>|<start>|<minutes>": a moved event is told again at its new time, and
 *  each alert time once (before 1.62 the key had no minutes: such an event was told for all). */
const sent = new Set<string>();
try {
  const kept = JSON.parse(localStorage.getItem(SENT_KEY) || '[]') as unknown;
  if (Array.isArray(kept)) for (const key of kept) if (typeof key === 'string') sent.add(key);
} catch {
  /* nothing was kept */
}

function keepSent(today: string): void {
  // Only what can still matter: today and tomorrow.
  for (const key of [...sent]) if (key.slice(0, 10) < today) sent.delete(key);
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify([...sent]));
  } catch {
    /* told again after a reload, at worst */
  }
}

// ---------- the events of a day ----------

const google = new Map<string, CalEvent[]>();

/** The Google events that start on a day (not the rest of one that began the day before). */
function googleOn(day: string): CalEvent[] {
  const key = `${feedVersion.value}|${day}`;
  let list = google.get(key);
  if (!list) {
    const before = addDays(day, -1);
    const all = googleEvents(before, day);
    // The id of a piece ends with its day: without it, the pieces of one event are the same.
    const run = (e: CalEvent) => e.id.slice(0, -11);
    const began = new Set(all.filter((e) => e.day === before).map(run));
    list = all.filter((e) => e.day === day && !began.has(run(e)));
    if (google.size > 6) google.clear();
    google.set(key, list);
  }
  return list;
}

let asked = 0;

/** Look for events that are due. Nobody would see it (Windows has notifications off, and Bento is
 *  out of view): it tells when Bento is back in view, with the minutes left then. */
function check(): void {
  // (Not while the Calendar plugin is off: its options stay as they are.)
  if (!live || !remindPrefs.value.on || !oneOfAll()) return;
  const now = Date.now();
  // Nobody may have looked at the page for hours (the tray): read the events again.
  if (now - asked > FRESH_MS) {
    asked = now;
    void refreshEvents(toIso(new Date(now)));
    if (calendars.value.length && now - (feedState.value.at ?? 0) > FRESH_MS) void readCalendars();
  }
  void canTell().then((can) => can && tell());
}

function tell(): void {
  const prefs = remindPrefs.value;
  if (!live || !prefs.on) return;
  const now = Date.now();
  const today = toIso(new Date(now));
  // Just before midnight the first events of tomorrow count too.
  const days = new Set([today, toIso(new Date(now + Math.max(...prefs.leads) * 60_000))]);
  let told = false;
  for (const day of days) {
    const base = fromIso(day);
    for (const ev of [...ownEventsOn(day), ...googleOn(day)]) {
      if (ev.start === null) continue;
      // Local clock time (not midnight + ms), so DST switch days stay exact.
      const at = new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.floor(ev.start / 60), ev.start % 60).getTime();
      const key = `${day}|${ev.id}|${ev.start}`;
      if (now > at + LATE_MS || sent.has(key)) continue;
      // The alert times that are due and were not told; one notification for all of them (the
      // page may have slept past two).
      const due = prefs.leads.filter((m) => now >= at - m * 60_000 && !sent.has(`${key}|${m}`));
      if (!due.length) continue;
      for (const m of due) sent.add(`${key}|${m}`);
      told = true;
      send(ev.title || 'Event', words(Math.round((at - now) / 60_000), ev.start, ev.end, ev.location ?? ''));
    }
  }
  if (told) keepSent(today);
}

let started = false;
/** The Calendar plugin is on (index.tsx: start). */
let live = false;

/** Start to look, or stop (the Calendar plugin is turned on or off). */
export function remindersLive(on: boolean): void {
  live = on;
  if (!on || started) return;
  started = true;
  window.setTimeout(check, 4000);
  window.setInterval(check, TICK_MS);
  // Back in view: a timer of a page out of view runs late.
  whenBack(check);
  // The calendars were read: an event that starts in a moment may be new.
  feedVersion.subscribe(check);
}

/** One for all devices (lib/prefs.ts): "calendar.remind.on", "calendar.remind.leads". At the end
 *  of the file: a value of the server runs check(), which needs all of the above. */
const shareRemind = syncedFields('calendar.remind', remindPrefs, keepRemind, tidyPrefs, () => hasKept(KEY));
