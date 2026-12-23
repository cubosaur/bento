export type ItemState = 'open' | 'done' | 'dropped';

export interface Item {
  id: string;
  day: string;
  text: string;
  state: ItemState;
  parentId: string | null;
  sort: number;
  tagId: string | null;
  /** The repeat this task belongs to (src/plugins/notes/repeat.ts), or null. */
  seriesId: string | null;
  /** 1.67: the task this one is a copy of: Bento made it on another day for a sub-task that was
   *  moved there, and it goes away when its last sub-task leaves it. Null or missing: a task of
   *  its own. */
  copyOf?: string | null;
}

/** How a task repeats: every N days, weeks (on these days, 0 Monday to 6 Sunday) or months. */
export interface Rule {
  unit: 'day' | 'week' | 'month';
  every: number;
  weekdays: number[];
  until: string | null;
}

export interface Series extends Rule {
  id: string;
  /** The day the rule counts from. */
  anchor: string;
  /** What its tasks are made with, and the rules it had before (shared/series.ts): with them this
   *  page works out the tasks of a week itself when the server cannot be reached. */
  text?: string;
  tagId?: string | null;
  sort?: number;
  firstDay?: string;
  past?: { upto: string; anchor: string; unit: string; every: number; weekdays: string; until: string | null }[];
}

/** All weeks at once, for the copy on this device. */
export interface AllWeeks {
  items: Item[];
  pages: WeekPage[];
  series: Series[];
  /** Tasks of a repeat that were deleted or moved: not to be made again. */
  away: string[];
}

export interface WeekPage {
  week: string;
  body: string;
  revision: number;
  updatedAt: string | null;
}

export interface WeekData {
  start: string;
  items: Item[];
  series: Series[];
  page: WeekPage;
}

export interface Tag {
  id: string;
  name: string;
  parentId: string | null;
  /** A key of TAG_COLORS (lib/tags.ts); null: the colour of the tag above it. */
  color: string | null;
  sort: number;
}

export interface TagCount extends Tag {
  total: number;
  open: number;
  /** Own events and notes with the tag (1.81; an older Worker sends none). */
  events?: number;
  notes?: number;
}

export type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';
/** How the person takes part in an event (version 1.24), the most first: runs it, takes part,
 *  watches or listens, need not be there; 'none' (1.26): N/A, set by hand (an event that is no
 *  meeting). An event without one (null) is N/A too, but teaches the memory nothing. */
export type Role = 'host' | 'active' | 'passive' | 'ignore' | 'none';

export interface CalEvent {
  id: string;
  day: string;
  /** Minutes from midnight; null: all day. */
  start: number | null;
  end: number | null;
  title: string;
  location: string;
  tagId: string | null;
  repeat: Repeat;
  until: string | null;
  /** Set on an event of a linked Google calendar (src/plugins/calendar/gcal.ts): the id of that calendar. Such
   *  an event is only shown: it is not stored in Bento and cannot be changed here. */
  source?: string;
  /** An event of a Google calendar: its id there, the same for all its repeats. The tag the
   *  person gives it is kept by this id (src/plugins/calendar/gcal.ts: eventTags). */
  uid?: string;
  /** How the person takes part (null: not said). */
  role?: Role | null;
  /** An all-day event over several days: its last day (null: one day). */
  endDay?: string | null;
  /** Where an own event came from (1.28): 'teams' imported from a screenshot of Teams; null made
   *  in Bento (a Google event has `source`). It shows at the bottom right of the event. */
  origin?: 'teams' | null;
  /** An own event that repeats: the days of repeats that are left out (1.38), because one repeat
   *  was changed on its own (it is an event of its own now) or deleted. */
  skip?: string[];
}

/** A Google calendar that Bento reads. Its tag gives its events their colour. */
export interface CalendarLink {
  id: string;
  name: string;
  tagId: string | null;
}

export type NoteKind = 'meeting' | 'achievement';

export interface Note {
  id: string;
  kind: NoteKind;
  day: string;
  title: string;
  body: string;
  tagId: string | null;
  /** A meeting note made from a meeting of the calendar ("Add meeting notes"): the id of that
   *  event (an own event: its id; an event of a Google calendar: its id there). With `day` it
   *  says which meeting, also of one that repeats. */
  eventId?: string | null;
  /** When that meeting starts: minutes from midnight. */
  start?: number | null;
}

export interface Settings {
  logo?: string;
}

/** The plugins of the person (lib/plugins.tsx): the order of the tabs, and the ones that are off. */
export interface PluginPrefs {
  order: string[];
  off: string[];
}

/** One setting as the server keeps it (lib/prefs.ts): its value, and the number of its last change. */
export interface PrefEntry {
  v: unknown;
  n: number;
}

export interface Boot {
  email: string;
  /** The settings of the person, one for all devices (a Worker before 1.114 sends none). */
  prefs?: Record<string, PrefEntry>;
  /** The order of the plugins and which are off (a Worker before them sends none). */
  plugins?: PluginPrefs;
  version: string;
  tags: Tag[];
  settings: Settings;
  calendars: CalendarLink[];
  /** The tags given to events of Google calendars: the id of the event there -> the id of a tag. */
  eventTags?: Record<string, string>;
  /** How the person takes part in events of Google calendars (version 1.24). */
  eventRoles?: Record<string, Role>;
  /** The names of the events that have a participation, the newest first (lib/tagMemory.ts). */
  roleHints?: { text: string; role: Role }[];
  /** The names of the tasks that have a tag, the newest first (lib/tagMemory.ts). */
  hints?: { text: string; tagId: string }[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

declare global {
  interface Window {
    /** The questions index.html already sent to the server, before the app was there: path → answer. */
    __early?: Record<string, Promise<Response> | undefined>;
  }
}

/** What the list of changes (lib/outbox.ts) and the questions here know of each other. */
export const net = {
  /** What was changed before a restart is known: no answer is given before that. */
  ready: Promise.resolve() as Promise<void>,
  /** The server answered; it did not. */
  reached: () => {},
  missed: () => {},
  /** Who is signed in ('': not known yet). */
  mail: () => '',
  /** The last question met the sign-in and not Bento. */
  signin: () => expired,
};
let expired = false;

/** One question to the Worker. A plugin whose routes need more than `api` has (a header of its
 *  own: the journal) asks with this. */
export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    // The first question for the start data was sent by index.html while the app still loaded.
    const early = init ? undefined : window.__early?.[path];
    if (early) delete window.__early![path];
    // (manual: a sign-in that ended answers with the way to the sign-in page, and says so here.)
    res = await (early ?? fetch(path, { ...init, credentials: 'same-origin', redirect: 'manual', headers: { 'Content-Type': 'application/json', ...init?.headers } }));
  } catch {
    // (The first questions of index.html follow the way to the sign-in page, and end here.)
    net.missed();
    throw new ApiError(0, 'Bento cannot be reached');
  }
  const type = res.headers.get('Content-Type') || '';
  const isJson = type.includes('application/json');
  // (A way that leads to a PC which is off: Tailscale, a tunnel.)
  if (!isJson && [502, 503, 504].includes(res.status)) {
    net.missed();
    throw new ApiError(0, 'Bento cannot be reached');
  }
  if (res.type === 'opaqueredirect' || (res.ok && !isJson)) {
    expired = true;
    net.missed();
    throw new ApiError(0, 'your sign-in has expired');
  }
  const body = isJson ? await res.json() : null;
  if (res.status !== 403 && res.status < 500) {
    expired = false;
    net.reached();
  }
  if (!init) await net.ready;
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string })?.error || `request failed (${res.status})`, body);
  return body as T;
}

const put = <T>(path: string, body: unknown) => call<T>(path, { method: 'PUT', body: JSON.stringify(body) });
const del = (path: string) => call<{ ok: true }>(path, { method: 'DELETE' });

export const newId = () => crypto.randomUUID();

export const mediaUrl = (asset: string) => `/api/media/${asset}`;

export const api = {
  boot: () => call<Boot>('/api/boot'),
  health: () => call<{ version: string; lastBackup: { at: string; items: number } | null }>('/api/health'),
  week: (start: string) => call<WeekData>(`/api/week?start=${start}`),
  allWeeks: () => call<AllWeeks>('/api/weeks'),
  putPage: (week: string, body: string, baseRevision: number) => put<WeekPage>(`/api/pages/${week}`, { body, baseRevision }),
  tags: () => call<{ tags: TagCount[] }>('/api/tags'),
  events: (from: string, to: string) => call<{ events: CalEvent[] }>(`/api/events?from=${from}&to=${to}`),
  /** The meetings of Teams deleted in Bento on these days (Import from Teams, 1.33). */
  droppedEvents: (from: string, to: string) => call<{ dropped: { day: string; start: number | null; title: string }[] }>(`/api/events/dropped?from=${from}&to=${to}`),
  notes: (kind: NoteKind) => call<{ notes: Note[] }>(`/api/notes?kind=${kind}`),
  putMedia: (id: string, blob: Blob) => call<{ id: string; size: number }>(`/api/media/${id}`, { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type } }),
  putSettings: (settings: Settings) => put<Settings>('/api/settings', settings),
  /** `ages`: how long ago (ms) each was changed. */
  putPrefs: (set: Record<string, unknown>, ages: Record<string, number>) => put<Record<string, PrefEntry>>('/api/prefs', { set, ages }),
  addCalendar: (url: string) => call<CalendarLink>('/api/calendars', { method: 'POST', body: JSON.stringify({ url }) }),
  putCalendar: (id: string, change: Partial<Pick<CalendarLink, 'name' | 'tagId'>>) => put<CalendarLink>(`/api/calendars/${id}`, change),
  deleteCalendar: (id: string) => del(`/api/calendars/${id}`),
  /** The iCal file of a linked calendar, as Google gives it now. */
  calendarFeed: async (id: string): Promise<string> => {
    let res: Response;
    try {
      res = await fetch(`/api/calendars/${id}/feed`, { credentials: 'same-origin' });
    } catch {
      throw new ApiError(0, 'Bento cannot be reached');
    }
    const type = res.headers.get('Content-Type') || '';
    if (!res.ok) throw new ApiError(res.status, type.includes('application/json') ? ((await res.json()) as { error?: string }).error || 'could not be read' : `could not be read (${res.status})`);
    if (!type.includes('text/calendar')) throw new ApiError(res.status, 'your sign-in has expired');
    return res.text();
  },
};
