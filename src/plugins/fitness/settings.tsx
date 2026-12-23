import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Dialog } from '../../components/Panels';
import { OptionRow, SetCard, SwitchRow } from '../../components/SettingsKit';
import { ApiError } from '../../lib/api';
import { toast, useSignal } from '../../lib/signal';
import { ConnectForm } from './Connect';
import { prefs, setPrefs, type Group } from './prefs';
import { deleteAll, disconnect, readNow, readState, reading, setInExport, state } from './store';

/* The settings of Fitness (Settings, Plugins): the connection to Garmin, what shows, and its
 * data. No PIN. */

const failed = (what: string) => (err: unknown) => toast(`${what}: ${err instanceof ApiError ? err.message : 'no connection'}.`, true);

/** Garmin: the key, the last reading. */
export function ConnectionCard() {
  const s = useSignal(state);
  const busy = useSignal(reading);
  const [replace, setReplace] = useState(false);
  useEffect(() => void readState().catch(() => undefined), []);
  // (A new key was taken: the field goes.)
  useEffect(() => setReplace(false), [s.connected, s.keyBad, s.at]);
  const read = s.at ? new Date(s.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
  return (
    <SetCard title="Garmin">
      {s.known && !s.connected && <ConnectForm />}
      {s.connected && (
        <div className="set-switches">
          <OptionRow title="Garmin key" text={s.keyBad ? 'Garmin does not take it any more.' : 'Kept on the server of Bento. It can only read.'}>
            <span className="set-actions">
              <button className="btn" onClick={() => setReplace(!replace)}>
                Replace
              </button>
              <button className="btn" onClick={() => void disconnect().catch(failed('Not disconnected'))}>
                Disconnect
              </button>
            </span>
          </OptionRow>
          {(replace || s.keyBad) && <ConnectForm replace />}
          <OptionRow title="Last read" text={s.error && !s.keyBad ? `${read ?? 'Never'}. ${s.error}.` : (read ?? 'Not yet')}>
            <button className="btn" disabled={busy || s.keyBad} onClick={() => void readNow(true)}>
              {busy ? 'Reading…' : 'Read now'}
            </button>
          </OptionRow>
        </div>
      )}
    </SetCard>
  );
}

const WHAT: { id: Group; title: string; text: string }[] = [
  { id: 'sleep', title: 'Sleep', text: 'The nights and their score.' },
  { id: 'heart', title: 'Heart', text: 'Heart rate, resting heart rate, HRV.' },
  { id: 'energy', title: 'Energy', text: 'Body Battery, stress, breathing, blood oxygen.' },
  { id: 'moves', title: 'Movement', text: 'Steps, activities, calories, intensity minutes.' },
  { id: 'body', title: 'Body', text: 'VO2 max, fitness age, weight, water, food.' },
];

/** What shows on the page (one for all devices: lib/prefs.ts). */
export function ShowCard() {
  const { hidden } = useSignal(prefs);
  return (
    <SetCard title="What shows">
      <div className="set-switches">
        {WHAT.map((w) => {
          const on = !hidden.includes(w.id);
          return (
            // One of them stays on.
            <SwitchRow key={w.id} title={w.title} text={w.text} checked={on} disabled={on && hidden.length === WHAT.length - 1} onChange={(is) => setPrefs({ hidden: is ? hidden.filter((g) => g !== w.id) : [...hidden, w.id] })} />
          );
        })}
      </div>
    </SetCard>
  );
}

/** Fitness in Export everything, or gone. */
export function DataCard() {
  const s = useSignal(state);
  const [asks, setAsks] = useState(false);
  return (
    <SetCard title="Data">
      <div className="set-switches">
        <SwitchRow title="Fitness in Export" text="Export everything (Settings, Data) has it too." checked={s.inExport} disabled={!s.known} onChange={(on) => void setInExport(on).catch(failed('Not changed'))} />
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
        <Dialog title="Delete all of Fitness?" onClose={() => setAsks(false)}>
          <p>Everything Bento read from Garmin goes, and Garmin is disconnected. It all stays in Garmin Connect.</p>
          <div className="actions">
            <button className="btn" autoFocus onClick={() => setAsks(false)}>
              Cancel
            </button>
            <button
              className="btn danger"
              onClick={() => {
                setAsks(false);
                void deleteAll().then(() => toast('Fitness is empty.'), failed('Not deleted'));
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
