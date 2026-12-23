import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Dialog } from '../../components/Panels';
import { Choice, OptionRow, SetCard, SwitchRow } from '../../components/SettingsKit';
import { TOUCH_DEVICE } from '../../lib/app';
import { fromClock, toClock } from '../../lib/dates';
import { allowNotifications, canNotify } from '../../lib/notify';
import { toast, useSignal } from '../../lib/signal';
import { fingerCan, fingerDisable, fingerEnable, fingerHere, fingerId } from './finger';
import { pinFlow } from './Pin';
import { prefs, setPrefs, type Font, type LockAfter, type TextSize } from './prefs';
import { remindAgain, sendTest } from './reminder';
import { deleteAll, exportText, lock, pinAnswer, readLock, setInExport, type PinAnswer } from './store';

/* The settings of the Journal plugin (Settings, Plugins: Lock, Writing, Data; Settings,
 * Notifications: the reminder to write). */

/** Something that needs the PIN first, when one is set: the dialog asks for it and runs it. */
function withPin(title: string, run: (pin?: string) => Promise<PinAnswer>, said?: string): void {
  const tell = (out: PinAnswer) => {
    if (out.ok) said && toast(said);
    else if (out.left < 0 && out.text && !lock.value.pin) toast(out.text, true);
    return out;
  };
  if (lock.value.pin) pinFlow.set({ kind: 'ask', title, run: (pin) => run(pin).then(tell) });
  else void run().then(tell);
}

/** The PIN, when the journal locks by itself, and the fingerprint of the phone. */
export function LockCard() {
  const state = useSignal(lock);
  const p = useSignal(prefs);
  const finger = useSignal(fingerId);
  const [can, setCan] = useState<'yes' | 'none' | 'no'>('no');
  useEffect(() => {
    void readLock().catch(() => undefined);
    void fingerCan().then(setCan);
  }, []);
  const fingerOn = !!finger && state.devices.includes(finger);
  const turnFinger = (on: boolean) => {
    if (!on) return void fingerDisable();
    const said = (ok: boolean) => toast(ok ? 'Your fingerprint opens the journal on this phone.' : 'The fingerprint was not given.', !ok);
    // From an open journal at once; else the PIN first (in Settings the journal is locked most of the time).
    if (state.open) void fingerEnable().then(said, () => toast('Bento cannot be reached.', true));
    else
      pinFlow.set({
        kind: 'ask',
        title: 'PIN',
        run: (pin) =>
          fingerEnable(pin).then((ok): PinAnswer => {
            said(ok);
            return { ok: true };
          }, pinAnswer),
      });
  };
  return (
    <SetCard title="Lock">
      <div className="set-switches">
        <SwitchRow title="PIN lock" text="Four numbers open the journal, on every device. Without them nothing of it shows." checked={state.pin} disabled={!state.known} onChange={(on) => pinFlow.set({ kind: on ? 'set' : 'off' })} />
        {state.pin && (
          <>
            <OptionRow title="PIN">
              <span className="set-actions">
                <button className="btn" onClick={() => pinFlow.set({ kind: 'change' })}>
                  Change PIN
                </button>
                <button className="btn" onClick={() => pinFlow.set({ kind: 'forgot' })}>
                  Forgot PIN
                </button>
              </span>
            </OptionRow>
            <OptionRow title="Lock" text={TOUCH_DEVICE ? 'When another tab is opened, or that long after. It always locks when Bento leaves the screen.' : 'When another tab is opened, or that long after the journal was last on the screen.'}>
              <Choice<LockAfter>
                label="Lock"
                value={p.lock}
                onChange={(lock) => setPrefs({ lock })}
                options={[
                  { id: 0, label: 'On leaving' },
                  { id: 1, label: '1 min' },
                  { id: 5, label: '5 min' },
                  { id: 15, label: '15 min' },
                ]}
              />
            </OptionRow>
            {!TOUCH_DEVICE && <SwitchRow title="Lock when Bento is minimized or the PC sleeps" text="Also when its window goes next to the clock." checked={p.lockHidden} onChange={(lockHidden) => setPrefs({ lockHidden })} />}
            {fingerHere && can !== 'no' && (
              <SwitchRow
                title="Fingerprint"
                text={can === 'none' ? 'Set up a fingerprint in the settings of the phone first.' : 'Your fingerprint opens the journal on this phone. The PIN still does.'}
                checked={fingerOn}
                disabled={can === 'none'}
                onChange={turnFinger}
              />
            )}
          </>
        )}
      </div>
    </SetCard>
  );
}

/** How the text of a day looks on this device. */
export function WritingCard() {
  const p = useSignal(prefs);
  return (
    <SetCard title="Writing">
      <div className="set-switches">
        <OptionRow title="Font">
          <Choice<Font>
            label="Font"
            value={p.font}
            onChange={(font) => setPrefs({ font })}
            options={[
              { id: 'sans', label: 'Sans' },
              { id: 'serif', label: 'Serif' },
              { id: 'mono', label: 'Mono' },
            ]}
          />
        </OptionRow>
        <OptionRow title="Text size">
          <Choice<TextSize>
            label="Text size"
            value={p.size}
            onChange={(size) => setPrefs({ size })}
            options={[
              { id: 'small', label: 'Small' },
              { id: 'standard', label: 'Standard' },
              { id: 'large', label: 'Large' },
            ]}
          />
        </OptionRow>
        <SwitchRow title="Word count" text="The number of words under the text of a day." checked={p.words} onChange={(words) => setPrefs({ words })} />
      </div>
    </SetCard>
  );
}

/** The journal elsewhere: in Export everything, as a text file, or gone. Each asks for the PIN. */
export function DataCard() {
  const state = useSignal(lock);
  const [asks, setAsks] = useState(false);
  return (
    <SetCard title="Data">
      <div className="set-switches">
        <SwitchRow
          title="The journal in Export"
          text="Export everything (Settings, Data) has the journal too."
          checked={state.inExport}
          disabled={!state.known}
          onChange={(on) => (on ? withPin('PIN', (pin) => setInExport(true, pin)) : void setInExport(false))}
        />
      </div>
      <div className="set-row">
        <span className="grow" />
        <span className="set-actions">
          <button className="btn" onClick={() => withPin('PIN', exportText)}>
            <Icon name="download" size={15} />
            Export as text
          </button>
          <button className="btn danger" onClick={() => setAsks(true)}>
            <Icon name="trash" size={15} />
            Delete journal
          </button>
        </span>
      </div>
      {asks && (
        <Dialog title="Delete the journal?" onClose={() => setAsks(false)}>
          <p>Every day you wrote goes, for good. This cannot be undone.</p>
          <div className="actions">
            <button className="btn" autoFocus onClick={() => setAsks(false)}>
              Cancel
            </button>
            <button
              className="btn danger"
              onClick={() => {
                setAsks(false);
                withPin('PIN', deleteAll, 'The journal is deleted.');
              }}
            >
              Delete journal
            </button>
          </div>
        </Dialog>
      )}
    </SetCard>
  );
}

/** A time of 24 hours to type ("21:00"): a field, not a list of times. */
function TimeInput({ value, label, disabled, onChange }: { value: number; label: string; disabled?: boolean; onChange: (min: number) => void }) {
  const [text, setText] = useState(toClock(value));
  useEffect(() => setText(toClock(value)), [value]);
  const commit = () => {
    const min = fromClock(text);
    if (min !== null && min !== value) onChange(min);
    else setText(toClock(value));
  };
  return (
    <input
      className="field jr-time"
      inputMode="numeric"
      value={text}
      maxLength={5}
      placeholder="21:00"
      aria-label={`${label} (24 hours)`}
      title={`${label}: hours and minutes, 24 hours`}
      autoComplete="off"
      disabled={disabled}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.currentTarget.blur()}
    />
  );
}

/** Settings, Notifications, Journal: a reminder to write, once a day at a time that is typed. */
export function ReminderCard() {
  const p = useSignal(prefs);
  const turn = async (on: boolean) => {
    if (on && !(await allowNotifications())) {
      toast('Notifications are blocked for Bento in this browser. Allow them in the settings of the browser.', true);
      return;
    }
    setPrefs({ remind: on });
    if (on) remindAgain();
  };
  if (!canNotify) return null;
  return (
    <SetCard title="Daily reminder">
      <div className="set-switches">
        <SwitchRow title="Remind me to write" text="Once a day, unless that day has a text already." checked={p.remind} onChange={(on) => void turn(on)} />
        <OptionRow title="Time" off={!p.remind}>
          <TimeInput
            value={p.remindAt}
            label="Time of the reminder"
            disabled={!p.remind}
            onChange={(remindAt) => {
              setPrefs({ remindAt });
              remindAgain();
            }}
          />
        </OptionRow>
      </div>
      <div className="set-row">
        <span className="grow" />
        <button className="btn" disabled={!p.remind} onClick={sendTest}>
          Send a test
        </button>
      </div>
    </SetCard>
  );
}
