import { useEffect, useMemo, useRef, useState } from 'react';
import { clearKept } from '../lib/kept';
import { hosting, hostInfo, joining, moving, readHost } from '../lib/hosting';
import { Locked, LOCK_NAMES, startMove, type Lock } from '../lib/move';
import { Signal, toast, useSignal } from '../lib/signal';
import { Dialog } from './Panels';
import { PinBox } from './PinLock';

/* What the Windows app asks about where the data is (lib/hosting.ts): let another device in, and
 * bring the data along on a move. Over whatever page shows. */

export function HostDialogs() {
  const ask = useSignal(joining);
  const way = useSignal(moving);
  if (!hosting) return null;
  return (
    <>
      {ask && <JoinDialog key={ask.id} />}
      {way && <MoveDialog way={way} />}
    </>
  );
}

/** Another device shows four numbers, and so does this PC. */
function JoinDialog() {
  const ask = useSignal(joining)!;
  const say = (yes: boolean) => {
    joining.set(null);
    void hosting!.answer(ask.id, yes).then(
      (heard) => {
        if (yes) toast(heard ? `${ask.kind === 'phone' ? 'Phone' : 'PC'} added` : 'It waited too long. Try again on the other device.', !heard);
        window.setTimeout(() => void readHost().catch(() => undefined), 1800);
      },
      () => undefined,
    );
  };
  return (
    <Dialog title={ask.kind === 'phone' ? 'Let a new phone in?' : 'Let another PC in?'} onClose={() => say(false)}>
      <div className="join-code">{ask.code}</div>
      {!['Phone', 'Tablet', 'PC'].includes(ask.name) && <p className="dim join-name">{ask.name}</p>}
      <div className="actions">
        <button className="btn" onClick={() => say(false)}>
          No
        </button>
        <button className="btn primary" onClick={() => say(true)}>
          Yes, it is mine
        </button>
      </div>
    </Dialog>
  );
}

/** The data comes along: the PINs that are needed, then a bar. */
function MoveDialog({ way }: { way: 'in' | 'out' }) {
  const move = useMemo(() => startMove(way), [way]);
  const [locks, setLocks] = useState<Lock[]>([]);
  const [done, setDone] = useState(0);
  const [wrong, setWrong] = useState<string | null>(null);
  const pins = useMemo(() => ({ state: new Signal({ until: 0 }) }), []);
  const begun = useRef(false);

  const finish = async () => {
    if (way === 'in') return hosting!.here(false);
    await hosting!.carried();
    // The page reads everything anew.
    await clearKept();
    location.reload();
  };
  const run = () => {
    setWrong(null);
    move.run(setDone).then(finish).catch((err: unknown) => {
      if (err instanceof Locked) setLocks(err.locks);
      else if ((err as Error).message !== 'stopped') setWrong((err as Error).message || String(err));
    });
  };
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    run();
  }, []);
  const leave = () => {
    move.stop();
    moving.set(null);
    void hosting!.carried().then(readHost).catch(() => undefined);
    toast(way === 'in' ? 'Bento stays where it is.' : 'Your data stays on this PC as well: Settings, Hosting.');
  };

  if (locks.length) {
    return (
      <Dialog title={`The PIN of ${LOCK_NAMES[locks[0]]}`} onClose={leave}>
        <PinBox
          key={locks[0]}
          lock={pins}
          onPin={async (pin) => {
            const out = await move.unlock(locks[0], pin);
            if (!out.ok) {
              if (out.wait) pins.state.set({ until: Date.now() + out.wait * 1000 });
              return out;
            }
            const rest = locks.slice(1);
            setLocks(rest);
            if (!rest.length) run();
            return out;
          }}
        />
      </Dialog>
    );
  }
  return (
    <Dialog title={way === 'in' ? 'Moving to this PC' : 'Moving to your server'} onClose={leave}>
      {wrong ? (
        <>
          <p>{wrong}</p>
          <div className="actions">
            <button className="btn" onClick={leave}>
              {way === 'in' ? 'Cancel' : 'Go on without it'}
            </button>
            <button className="btn primary" onClick={run}>
              Try again
            </button>
          </div>
        </>
      ) : (
        <div className="move-bar" role="progressbar" aria-valuenow={Math.round(done * 100)}>
          <i style={{ width: `${Math.max(3, done * 100)}%` }} />
        </div>
      )}
    </Dialog>
  );
}

/** Settings, Hosting: the other place was picked. */
export function SwitchDialog({ to, address, onClose }: { to: 'pc' | 'server'; address?: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const info = useSignal(hostInfo);
  const go = (carry: boolean) => {
    setBusy(true);
    const no = (err: unknown) => {
      setBusy(false);
      toast(WHY[String(err)] ?? 'That did not work. Try again.', true);
    };
    if (to === 'server') void hosting!.server(address!, carry).catch(no);
    else if (carry) void hosting!.here(true).then(() => (onClose(), moving.set('in')), no);
    else void hosting!.here(false).catch(no);
  };
  return (
    <Dialog title={to === 'pc' ? 'Move to this PC?' : 'Move to your own server?'} onClose={onClose}>
      <p className="dim">Your data stays where it is now as well, until you delete it there.{to === 'pc' && info?.data ? ' This PC has a Bento already: what is in it stays.' : ''}</p>
      <div className="stack">
        <button className="btn primary" disabled={busy} onClick={() => go(true)}>
          Take my data along
        </button>
        <button className="btn" disabled={busy} onClick={() => go(false)}>
          Only switch
        </button>
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

/** What the app says when it cannot (desktop/src-tauri/src/server.rs, local/store.rs). */
export const WHY: Record<string, string> = {
  address: 'This is not an address.',
  none: 'No Bento at this address.',
  unreachable: 'Nothing answers at this address.',
  newer: 'The data on this PC is from a newer Bento. Update Bento first.',
  broken: 'The data file on this PC cannot be read.',
  busy: 'Another Bento has this data open.',
  folder: 'Bento cannot use this folder.',
  inside: 'Pick a folder that is not inside the one Bento uses now.',
};
