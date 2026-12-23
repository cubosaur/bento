import { copied, REPEAT_WORDS } from './eventClip';
import { Dialog } from '../../components/Panels';

/** The paste of an event that repeats asks first (1.28): all its repeats from the day of the
 *  paste, or just this one. In the calendar and, since 1.77, next to a day of Notes. */
export function PasteAsk({ onPick, onClose }: { onPick: (series: boolean) => void; onClose: () => void }) {
  const c = copied.value;
  if (!c) return null;
  return (
    <Dialog title={`“${c.ev.title}” repeats ${REPEAT_WORDS[c.ev.repeat]}`} onClose={onClose}>
      <p>Paste all of its repeats, or just this one?</p>
      <div className="actions">
        <button className="btn" onClick={() => onPick(false)}>
          Just this one
        </button>
        <button className="btn primary" autoFocus onClick={() => onPick(true)}>
          All repeats
        </button>
      </div>
    </Dialog>
  );
}
