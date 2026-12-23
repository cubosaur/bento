import { useEffect, useState } from 'react';
import { OptionRow, SetCard } from '../../components/SettingsKit';
import { useSignal } from '../../lib/signal';
import { data, load, setTarget, state } from './store';

/* The settings of Consistency (Settings, Plugins): when a day counts for the streak. */

/** A share in percent that is typed. */
function PercentInput({ value, disabled, onChange }: { value: number; disabled: boolean; onChange: (percent: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text.replace('%', '').trim());
    if (Number.isInteger(n) && n >= 1 && n <= 100 && n !== value) onChange(n);
    else setText(String(value));
  };
  return (
    <span className="cs-pct">
      <input
        className="field"
        inputMode="numeric"
        value={text}
        maxLength={4}
        disabled={disabled}
        aria-label="Successful day, in percent"
        title="1 to 100%"
        autoComplete="off"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.currentTarget.blur()}
      />
      %
    </span>
  );
}

export function StreakCard() {
  const d = useSignal(data);
  const ready = useSignal(state) === 'ready';
  useEffect(() => void load(), []);
  return (
    <SetCard title="Streak">
      <div className="set-switches">
        <OptionRow title="Successful day" text="A day counts for the streak when this much of its daily routines is done.">
          <PercentInput value={d.target} disabled={!ready} onChange={setTarget} />
        </OptionRow>
      </div>
    </SetCard>
  );
}
