import { Icon } from '../../components/Icon';
import { PinDialogs } from '../../components/PinLock';
import { fromIso, monthName, monthYear, todayIso } from '../../lib/dates';
import { later } from '../../lib/later';
import type { PageProps, Plugin } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import { Picture } from './picture';
import { watchReminder } from './reminder';
import { DataCard, LockCard, NearCard, TrackCard } from './settings';
import { addMonths, lock, month, monthOf, NAME, readState } from './store';

const CycleView = later(() => import('./CycleView').then((m) => m.CycleView));

/** After the name in the title: the month that shows ("Health · December 2026"). */
function CycleTitle({ bar }: PageProps) {
  const first = useSignal(month);
  return <>{bar ? `${monthName(first).slice(0, 3)} ${fromIso(first).getFullYear()}` : monthYear(first)}</>;
}

/** Back to this month, on another one. */
function ThisMonth() {
  const state = useSignal(lock.state);
  const first = useSignal(month);
  const now = monthOf(todayIso());
  if (first === now || !state.known || (state.pin && !state.open)) return null;
  return (
    <button className="icon-btn this-week" aria-label="This month" title="This month (Ctrl+.)" onClick={() => month.set(now)}>
      <Icon name="today" />
    </button>
  );
}

/** At the left: on a phone This month, where another page has This week; else the month. */
function CycleLead({ bar }: PageProps) {
  const first = useSignal(month);
  return bar ? <ThisMonth /> : <span className="month">{monthYear(first)}</span>;
}

/** At the right: Lock now, this month (on another one), and the arrows of the month. */
function CycleHead({ bar }: PageProps) {
  const state = useSignal(lock.state);
  const first = useSignal(month);
  if (!state.known || (state.pin && !state.open)) return null;
  return (
    <>
      {state.pin && (
        <button className="icon-btn" aria-label="Lock now" title="Lock now (Ctrl+L)" onClick={lock.lockNow}>
          <Icon name="lock" />
        </button>
      )}
      {!bar && <ThisMonth />}
      <div className="week-nav">
        <button className="icon-btn" aria-label="Earlier month" title="Earlier month (Ctrl+←)" onClick={() => month.set(addMonths(first, -1))}>
          <Icon name="left" />
        </button>
        <button className="icon-btn" aria-label="Later month" title="Later month (Ctrl+→)" onClick={() => month.set(addMonths(first, 1))}>
          <Icon name="right" />
        </button>
      </div>
    </>
  );
}

/** At the end of the tab in the sidebar, whenever Health has a PIN. */
function CycleMark() {
  const state = useSignal(lock.state);
  if (!state.pin) return null;
  if (!state.open)
    return (
      <span className="nav-lock" role="img" aria-label="Locked">
        <Icon name="lock" size={14} />
      </span>
    );
  return (
    <button className="icon-btn nav-lock" aria-label="Lock Health" title="Lock Health" onClick={lock.lockNow}>
      <Icon name="unlock" size={14} />
    </button>
  );
}

/* Health: the period days and the migraine days of a month, and an estimate of the next period.
 * A day is a period day, a migraine day, both or neither. Behind a PIN of its own
 * if the person sets one. Its id is `cycle` (/api/health was taken); the name can change. */

const cycle: Plugin = {
  id: 'cycle',
  name: NAME,
  icon: 'pulse',
  text: 'The period and migraines, day by day.',
  author: 'Angelo Tsiflas',
  page: CycleView,
  picture: Picture,
  // (This month stays this month.)
  place: { get: () => (month.value === monthOf(todayIso()) ? undefined : month.value), set: (v) => month.set(typeof v === 'string' ? v : monthOf(todayIso())) },
  // The month after its name, and in the head: this month, the lock, the arrows of the month.
  title: CycleTitle,
  lead: CycleLead,
  head: CycleHead,
  mark: CycleMark,
  settings: [TrackCard, LockCard, DataCard],
  // (Settings, Notifications: Period is near.)
  notifications: [NearCard],
  adds: {
    // The dialogs of its PIN, on whatever page they are asked for (the page, Settings).
    overlay: () => <PinDialogs lock={lock} />,
  },
  // While it is on: it locks by itself, and the notification tells. Turned off, it is locked and
  // nothing of it stays on the page; its days, its settings and its PIN are kept.
  start: () => {
    void readState().catch(() => undefined);
    // Forgot PIN, and the person is back from the new sign-in: the new PIN.
    if (lock.resetAsked()) lock.flow.set({ kind: 'set', reset: true });
    const offLock = lock.watch();
    const offReminder = watchReminder();
    return () => {
      offLock();
      offReminder();
    };
  },
};

export default cycle;
