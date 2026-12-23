import { Icon } from '../../components/Icon';
import type { CalEvent } from '../../lib/api';
import { TOUCH_DEVICE } from '../../lib/app';
import { later } from '../../lib/later';
import type { PageProps, Plugin } from '../../lib/plugins';
import { DayMeetings } from './DayMeetings';
import { eventsOn, onOwnEvents, ownEventsOn, refreshEvents } from './events';
import { calendars, calendarsLive, eventRoles, eventTags, feedState, feedVersion, googleEvents, readCalendars } from './gcal';
import { remindersLive } from './reminders';
import { RepeatDialog } from './RepeatDialog';
import { Picture } from './picture';
import { GoogleCalendarCard, RemindersCard } from './settings';
import { teamsAsk } from './teamsImport';

const CalendarView = later(() => import('./CalendarView').then((m) => m.CalendarView));

/* Calendar: the week of events (own ones, and those of linked Google calendars), Import from
 * Teams, a notification before an event, and the meetings next to a day of Notes. */

declare module '../../lib/plugins' {
  interface Services {
    /** The events of the calendar, own ones and those of Google calendars, for a page that
     *  shows meetings (the meeting notes by week): the events of a day in the order of the
     *  page, a quiet read of the days around a day, and a word when they changed. */
    'calendar.events': { on: (day: string) => CalEvent[]; fresh: (day: string) => Promise<void>; watch: (fn: () => void) => () => void };
  }
}

function Page({ start, mobile, setStart, go }: PageProps) {
  return <CalendarView start={start} mobile={mobile} onWeek={setStart} go={go} />;
}

/** The events of a day and their news: for the widgets of the phone and for other pages. */
const dayEvents = {
  on: (day: string) => eventsOn([...ownEventsOn(day), ...googleEvents(day, day)], day),
  watch: (fn: () => void) => {
    const offs = [onOwnEvents(fn), feedVersion.subscribe(fn), eventTags.subscribe(fn), eventRoles.subscribe(fn)];
    return () => offs.forEach((off) => off());
  },
};

/** In the head of the page: Import from Teams. (In one column the button stands next to New
 *  event: CalendarView.) Not on a phone, also not on its side (1.89: a
 *  screenshot of Teams is made on the PC). */
function Head({ mobile }: PageProps) {
  if (mobile || TOUCH_DEVICE) return null;
  return (
    <button className="icon-btn" aria-label="Import from Teams" title="Import from Teams: paste a screenshot of your week there (Ctrl+V)" onClick={() => teamsAsk.set({ image: null })}>
      <Icon name="paste" />
    </button>
  );
}

const calendar: Plugin = {
  id: 'calendar',
  name: 'Calendar',
  icon: 'calendar',
  text: 'Your events, your Google calendars and Import from Teams.',
  author: 'Angelo Tsiflas',
  page: Page,
  picture: Picture,
  byWeek: true,
  head: Head,
  settings: [GoogleCalendarCard],
  // (Settings, Notifications: the notification before an event.)
  notifications: [RemindersCard],
  adds: {
    // The meetings of a day next to its tasks (Notes).
    'notes.day': DayMeetings,
    // A change of one repeat of an event asks, on whatever page it was made.
    overlay: RepeatDialog,
  },
  offers: {
    // The widgets of the phone: Today, Next meeting, Meetings.
    'widget.meetings': {
      ...dayEvents,
      fresh: async (today) => {
        await Promise.all([refreshEvents(today), calendars.value.length && Date.now() - (feedState.value.at ?? 0) > 5 * 60_000 ? readCalendars().catch(() => undefined) : null]);
      },
    },
    // The meeting notes by week: the meetings of its days. (The linked calendars are read while
    // this plugin is on: `start` below.)
    'calendar.events': { ...dayEvents, fresh: refreshEvents },
  },
  // While it is on: the linked calendars are read, and a notification tells before an event.
  start: () => {
    calendarsLive(true);
    remindersLive(true);
    return () => {
      calendarsLive(false);
      remindersLive(false);
    };
  },
  // A widget of the phone opens the calendar.
  opens: (what) => what === 'calendar',
};

export default calendar;
