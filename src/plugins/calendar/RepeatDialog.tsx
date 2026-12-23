import { longDate } from '../../lib/dates';
import { repeatAsk, type RepeatChoice } from './repeatEdit';
import { useSignal } from '../../lib/signal';
import { Dialog } from '../../components/Panels';

/** The question for a change or a delete of one repeat of an event (repeatEdit.ts, 1.38): this
 *  event, this and the following ones, or all of them. Escape or Cancel lets it be. On every page
 *  (App.tsx), as a change can come from the calendar and from the page of the week. */
export function RepeatDialog() {
  const a = useSignal(repeatAsk);
  if (!a) return null;
  const pick = (choice: RepeatChoice | null) => {
    repeatAsk.set(null);
    a.resolve(choice);
  };
  const title = a.ev.title.trim() || 'this event';
  return (
    <Dialog title={a.kind === 'delete' ? `Delete “${title}”` : `Change “${title}”`} onClose={() => pick(null)}>
      <div className="repeat-choices">
        <button className="btn" disabled={!a.one} autoFocus={a.one} onClick={() => pick('one')}>
          This event
          <span className="dim">{longDate(a.day)}</span>
        </button>
        <button className="btn" autoFocus={!a.one} onClick={() => pick('later')}>
          This and following events
        </button>
        <button className="btn" onClick={() => pick('all')}>
          All events
          <span className="dim">also past ones</span>
        </button>
      </div>
      <div className="actions">
        <button className="btn" onClick={() => pick(null)}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}
