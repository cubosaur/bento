import { Icon } from '../../components/Icon';
import { later } from '../../lib/later';
import type { Plugin } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import { PinFlow, pinFlow } from './Pin';
import { Picture } from './picture';
import { watchReminder } from './reminder';
import { DataCard, LockCard, ReminderCard, WritingCard } from './settings';
import { lock, lockNow, readLock, resetAsked, watchLock } from './store';

const JournalView = later(() => import('./JournalView').then((m) => m.JournalView));

/** In the head of the page, while a PIN is set and the journal is open: lock it now. */
function JournalHead() {
  const state = useSignal(lock);
  if (!state.pin || !state.open) return null;
  return (
    <button className="icon-btn" aria-label="Lock now" title="Lock now (Ctrl+L)" onClick={lockNow}>
      <Icon name="lock" />
    </button>
  );
}

/** At the end of the tab in the sidebar, whenever the journal has a PIN: closed lock, or button
 *  that locks it from any page while open. */
function JournalMark() {
  const state = useSignal(lock);
  if (!state.pin) return null;
  if (!state.open)
    return (
      <span className="nav-lock" role="img" aria-label="Locked">
        <Icon name="lock" size={14} />
      </span>
    );
  return (
    <button className="icon-btn nav-lock" aria-label="Lock the journal" title="Lock the journal" onClick={lockNow}>
      <Icon name="unlock" size={14} />
    </button>
  );
}

/* Journal: a free text for each day, behind a PIN of four numbers when the person sets one. */

const journal: Plugin = {
  id: 'journal',
  name: 'Journal',
  icon: 'journal',
  text: 'A free text for each day, behind a PIN if you like.',
  author: 'Angelo Tsiflas',
  page: JournalView,
  picture: Picture,
  byWeek: true,
  // The lock in the head of the page, and at the end of the tab (closed, or open: a click locks).
  head: JournalHead,
  mark: JournalMark,
  settings: [LockCard, WritingCard, DataCard],
  // (Settings, Notifications: the reminder to write.)
  notifications: [ReminderCard],
  adds: {
    // The dialogs of the PIN, on whatever page they are asked for (the page, Settings).
    overlay: PinFlow,
  },
  // While it is on: the journal locks by itself, and the reminder tells. Turned off, the journal
  // is locked and nothing of it stays on the page; its text and its PIN are kept.
  start: () => {
    void readLock().catch(() => undefined);
    // Forgot PIN, and the person is back from the new sign-in: the new PIN.
    if (resetAsked()) pinFlow.set({ kind: 'set', reset: true });
    const offLock = watchLock();
    const offReminder = watchReminder();
    return () => {
      offLock();
      offReminder();
      pinFlow.set(null);
    };
  },
};

export default journal;
