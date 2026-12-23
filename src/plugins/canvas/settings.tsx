import { useEffect } from 'react';
import { Choice, OptionRow, SetCard, SwitchRow } from '../../components/SettingsKit';
import { TOUCH_DEVICE } from '../../lib/app';
import type { LockAfter } from '../../lib/pinLock';
import { useSignal } from '../../lib/signal';
import { prefs, setPrefs, type TrayShows } from './prefs';
import { inExport, lock, readState, setInExport } from './store';

/* The settings of Canvas (Settings, Plugins). The background of the canvases is set where it is
 * seen: at the zoom of a canvas, on a phone behind More. */

/** When the tray shows on a PC. (On a phone it shows while something is in it.) */
export function TrayCard() {
  const p = useSignal(prefs);
  return (
    <SetCard title="Tray">
      <div className="set-switches">
        <OptionRow title="On a PC">
          <Choice<TrayShows>
            label="Show the tray on a PC"
            value={p.tray}
            onChange={(tray) => setPrefs({ tray })}
            options={[
              { id: 'always', label: 'Always' },
              { id: 'shared', label: 'Only with things from other devices' },
            ]}
          />
        </OptionRow>
      </div>
    </SetCard>
  );
}

/** The PIN, one for every canvas with a lock, and when they lock by themselves. */
export function LockCard() {
  const state = useSignal(lock.state);
  const p = useSignal(prefs);
  useEffect(() => void readState().catch(() => undefined), []);
  return (
    <SetCard title="Lock">
      <div className="set-switches">
        <SwitchRow
          title="PIN lock"
          text="One PIN for every canvas that you lock in its menu."
          checked={state.pin}
          disabled={!state.known}
          onChange={(on) => lock.flow.set({ kind: on ? 'set' : 'off' })}
        />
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
            <OptionRow title="Lock" text={TOUCH_DEVICE ? 'After a locked canvas is left, and always when Bento leaves the screen.' : 'After a locked canvas is left.'}>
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

/** Locked canvases in Export everything: off at first, and it asks for the PIN. */
export function DataCard() {
  const on = useSignal(inExport);
  const state = useSignal(lock.state);
  // Without a PIN no canvas is locked: nothing to choose.
  if (state.known && !state.pin) return null;
  return (
    <SetCard title="Data">
      <div className="set-switches">
        <SwitchRow
          title="Locked canvases in Export"
          text="Export everything (Settings, Data) has the other canvases always."
          checked={on}
          disabled={!state.known}
          onChange={(want) => (want ? lock.withPin('PIN', (pin) => setInExport(true, pin)) : void setInExport(false))}
        />
      </div>
    </SetCard>
  );
}
