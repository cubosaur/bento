import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Dialog } from '../../components/Panels';
import { Choice, OptionRow, SetCard, SwitchRow } from '../../components/SettingsKit';
import { TOUCH_DEVICE } from '../../lib/app';
import { allowNotifications, canNotify } from '../../lib/notify';
import type { LockAfter } from '../../lib/pinLock';
import { toast, useSignal } from '../../lib/signal';
import { prefs, setPrefs, type NearDays } from './prefs';
import { nearAgain, sendTest } from './reminder';
import { deleteAll, lock, NAME, readState, setInExport, setSettings, settings } from './store';

/* The settings of Health (Settings, Plugins: Track, Lock, Data; Settings, Notifications: Period
 * is near). The Lock card is
 * the one of the journal with a PIN of its own, without the fingerprint. */

/** The usual length of a cycle: a number of days that is typed. */
function DaysInput({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(text));
    if (/^\d{1,2}$/.test(text.trim()) && n >= 20 && n <= 45 && n !== value) onChange(n);
    else setText(String(value));
  };
  return (
    <span className="cy-days">
      <input
        className="field"
        inputMode="numeric"
        value={text}
        maxLength={2}
        aria-label="Usual cycle in days, 20 to 45"
        title="Usual cycle: 20 to 45 days"
        autoComplete="off"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.currentTarget.blur()}
      />
      days
    </span>
  );
}

/** What is tracked, and the usual cycle the estimate goes by at first. */
export function TrackCard() {
  const s = useSignal(settings);
  useEffect(() => void readState().catch(() => undefined), []);
  return (
    <SetCard title="Track">
      <div className="set-switches">
        {/* One of the two stays on. */}
        <SwitchRow title="Period" text="The period days, and the estimate of the next period." checked={s.period} disabled={!s.known || (s.period && !s.migraine)} onChange={(period) => void setSettings({ period })} />
        <SwitchRow title="Migraines" text="The days with a migraine." checked={s.migraine} disabled={!s.known || (s.migraine && !s.period)} onChange={(migraine) => void setSettings({ migraine })} />
        <OptionRow title="Usual cycle" text="The estimate goes by it until two cycles are logged." off={!s.period}>
          <DaysInput value={s.usual} onChange={(usual) => void setSettings({ usual })} />
        </OptionRow>
      </div>
    </SetCard>
  );
}

/** The PIN, and when Health locks by itself. */
export function LockCard() {
  const state = useSignal(lock.state);
  const p = useSignal(prefs);
  return (
    <SetCard title="Lock">
      <div className="set-switches">
        <SwitchRow title="PIN lock" text={`Four numbers open ${NAME}, on every device. Without them nothing of it shows.`} checked={state.pin} disabled={!state.known} onChange={(on) => lock.flow.set({ kind: on ? 'set' : 'off' })} />
        {state.pin && (
          <>
            <OptionRow title="PIN">
              <span className="set-actions">
                <button className="btn" onClick={() => lock.flow.set({ kind: 'change' })}>
                  Change PIN
                </button>
                <button className="btn" onClick={() => lock.flow.set({ kind: 'forgot' })}>
                  Forgot PIN
                </button>
              </span>
            </OptionRow>
            <OptionRow title="Lock" text={TOUCH_DEVICE ? 'When another tab is opened, or that long after. It always locks when Bento leaves the screen.' : `When another tab is opened, or that long after ${NAME} was last on the screen.`}>
              <Choice<LockAfter>
                label="Lock"
                value={p.lock}
                onChange={(after) => setPrefs({ lock: after })}
                options={[
                  { id: 0, label: 'On leaving' },
                  { id: 1, label: '1 min' },
                  { id: 5, label: '5 min' },
                  { id: 15, label: '15 min' },
                ]}
              />
            </OptionRow>
            {!TOUCH_DEVICE && <SwitchRow title="Lock when Bento is minimized or the PC sleeps" text="Also when its window goes next to the clock." checked={p.lockHidden} onChange={(lockHidden) => setPrefs({ lockHidden })} />}
          </>
        )}
      </div>
    </SetCard>
  );
}

/** Health elsewhere: in Export everything, or gone. Each asks for the PIN. */
export function DataCard() {
  const s = useSignal(settings);
  const [asks, setAsks] = useState(false);
  return (
    <SetCard title="Data">
      <div className="set-switches">
        <SwitchRow
          title={`${NAME} in Export`}
          text={`Export everything (Settings, Data) has the days of ${NAME} too.`}
          checked={s.inExport}
          disabled={!s.known}
          onChange={(on) => (on ? lock.withPin('PIN', (pin) => setInExport(true, pin)) : void setInExport(false))}
        />
      </div>
      <div className="set-row">
        <span className="grow" />
        <span className="set-actions">
          <button className="btn danger" onClick={() => setAsks(true)}>
            <Icon name="trash" size={15} />
            Delete all
          </button>
        </span>
      </div>
      {asks && (
        <Dialog title={`Delete all of ${NAME}?`} onClose={() => setAsks(false)}>
          <p>Every period day and every migraine day goes, for good. This cannot be undone.</p>
          <div className="actions">
            <button className="btn" autoFocus onClick={() => setAsks(false)}>
              Cancel
            </button>
            <button
              className="btn danger"
              onClick={() => {
                setAsks(false);
                lock.withPin('PIN', deleteAll, `${NAME} is empty.`);
              }}
            >
              Delete all
            </button>
          </div>
        </Dialog>
      )}
    </SetCard>
  );
}

/** Settings, Notifications, Health: a notification a few days before the period that is likely. */
export function NearCard() {
  const p = useSignal(prefs);
  const s = useSignal(settings);
  const turn = async (on: boolean) => {
    if (on && !(await allowNotifications())) {
      toast('Notifications are blocked for Bento in this browser. Allow them in the settings of the browser.', true);
      return;
    }
    setPrefs({ near: on });
    if (on) nearAgain();
  };
  if (!canNotify || !s.period) return null;
  return (
    <SetCard title="Period is near">
      <div className="set-switches">
        <SwitchRow title="Tell me before a period" text="Once, a few days before the period that is likely." checked={p.near} onChange={(on) => void turn(on)} />
        <OptionRow title="How long before" off={!p.near}>
          <Choice<NearDays>
            label="How long before"
            value={p.nearDays}
            disabled={!p.near}
            onChange={(nearDays) => {
              setPrefs({ nearDays });
              nearAgain();
            }}
            options={[
              { id: 1, label: '1 day' },
              { id: 2, label: '2 days' },
              { id: 3, label: '3 days' },
            ]}
          />
        </OptionRow>
      </div>
      <div className="set-row">
        <span className="grow" />
        <button className="btn" disabled={!p.near} onClick={sendTest}>
          Send a test
        </button>
      </div>
    </SetCard>
  );
}
