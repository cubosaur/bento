import { useState, type FormEvent } from 'react';
import { ApiError } from '../../lib/api';
import { toast } from '../../lib/signal';
import { connect } from './store';

/** Where a key is made: Garmin Connect, signed in. */
const KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken';

/** The field for the key of Garmin: on the page while nothing is connected (or the key has
 *  ended), and in Settings. The key goes to the server and never comes back. */
export function ConnectForm({ replace }: { replace?: boolean }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!key.trim() || busy) return;
    setBusy(true);
    try {
      await connect(key);
      setKey('');
      toast('Garmin is connected.');
    } catch (err) {
      toast(`Not connected: ${err instanceof ApiError ? err.message : 'no connection'}.`, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="ft-connect" onSubmit={add}>
      <input className="field grow" type="password" value={key} placeholder="Garmin key" aria-label="Garmin key" autoComplete="off" spellCheck={false} onChange={(e) => setKey(e.target.value)} />
      <button type="submit" className="btn primary" disabled={!key.trim() || busy}>
        {busy ? 'Connecting…' : replace ? 'Replace' : 'Connect'}
      </button>
      <a href={KEY_PAGE} target="_blank" rel="noreferrer">
        Make a key in Garmin Connect
      </a>
    </form>
  );
}
