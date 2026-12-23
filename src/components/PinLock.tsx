import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { email, TOUCH_DEVICE } from '../lib/app';
import { isOnPc } from '../lib/hosting';
import { ApiError } from '../lib/api';
import type { LockState, PinAnswer, PinFlow, PinLock } from '../lib/pinLock';
import { toast, useSignal, type Signal } from '../lib/signal';
import { Icon } from './Icon';
import { Dialog } from './Panels';

/* What draws a lock by a PIN (lib/pinLock.ts): the four dots (and, where a finger types, the
 * pad), the locked page of a plugin, and the dialogs that set, change and take away the PIN and
 * ask for it before something that needs it. The look is the one of the journal (a
 * made-up page behind a panel), and so are its styles (.pin-*,
 * .jr-lock-* in app.css).
 *
 * The fourth number sends the PIN: there is no button to confirm. A wrong one turns the dots red
 * and shakes them; five wrong ones wait (the server counts). On a PC the numbers are typed; a
 * touch screen has the pad. */

/** A pad shows where a finger is the pointer (a phone, a tablet, a PC with a touch screen only). */
const PAD = TOUCH_DEVICE || (typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The four dots, what they say, and the pad. `onPin` hears four numbers and says how it went. */
export function PinBox({ lock, onPin }: { lock: { state: Signal<LockState> | Signal<{ until: number }> }; onPin: (pin: string) => Promise<PinAnswer> }) {
  const box = useRef<HTMLDivElement>(null);
  const [pin, setPinText] = useState('');
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  /** A wrong PIN: the dots are red and shake for a moment (counted, so each one shakes anew). */
  const [flash, setFlash] = useState(false);
  const [shake, setShake] = useState(0);
  const until = useSignal(lock.state as Signal<{ until: number }>).until;
  const [now, setNow] = useState(Date.now());
  const waiting = until > now;
  /** What is typed while the last four numbers are still asked about is not taken. */
  const state = useRef({ pin, busy, waiting });
  state.current = { pin, busy, waiting };

  // The wait counts down.
  useEffect(() => {
    if (until <= Date.now()) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [until]);

  const press = useCallback(
    (k: string) => {
      const s = state.current;
      if (s.busy || s.waiting) return;
      if (k === 'x') {
        setPinText(s.pin.slice(0, -1));
        return;
      }
      if (s.pin.length >= 4) return;
      const next = s.pin + k;
      setBad(null);
      setPinText(next);
      if (next.length < 4) return;
      setBusy(true);
      void onPin(next).then((out) => {
        if (out.ok) {
          setBusy(false);
          setPinText('');
          return;
        }
        // Wrong: red, a shake, and empty again a moment later.
        setBad(out.left < 0 ? (out.text ?? null) : out.wait ? null : 'Wrong PIN');
        setShake((n) => n + 1);
        setFlash(true);
        window.setTimeout(() => {
          setPinText('');
          setFlash(false);
          setBusy(false);
          setNow(Date.now());
        }, 520);
      });
    },
    [onPin],
  );

  // A PC: the numbers are typed. Not into another field, not with Ctrl, and only by the box on
  // top (a dialog over the locked page has the keys).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = box.current;
      // (A switch that still has the focus, the one that opened the dialog, is no field.)
      if (!el || (e.target as HTMLElement).closest?.('input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable="true"]')) return;
      const top = [...document.querySelectorAll('.dialog-backdrop')].pop();
      if (top ? !top.contains(el) : document.querySelector('[data-popover]')) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('x');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [press]);

  const say = waiting ? `Try again in ${clock(until - now)}` : (bad ?? (PAD ? '' : 'Type your PIN'));
  return (
    <div className="pin" ref={box} role="group" aria-label="PIN">
      <span className={`pin-say${bad && !waiting ? ' bad' : ''}`} role="status">
        {say}
      </span>
      <div key={shake} className={`pin-dots${flash ? ' bad shake' : ''}${waiting && !flash ? ' off' : ''}`} aria-label={`${pin.length} of 4 numbers`} role="img">
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={i < pin.length ? 'on' : ''} />
        ))}
      </div>
      {PAD && (
        <div className="pin-pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
            <button key={n} disabled={waiting} onClick={() => press(n)}>
              {n}
            </button>
          ))}
          <span />
          <button disabled={waiting} onClick={() => press('0')}>
            0
          </button>
          <button className="quiet" aria-label="Take the last number back" disabled={waiting} onClick={() => press('x')}>
            <Icon name="backspace" size={22} />
          </button>
        </div>
      )}
    </div>
  );
}

/** The locked page of a plugin: `veil` is what stands behind the panel, made up (nothing of the
 *  data is in the page while it is locked). `name`: what is locked, when it is not all of the
 *  plugin (one canvas). */
export function LockPage({ lock, veil, name = lock.name }: { lock: PinLock; veil: ReactNode; name?: string }) {
  // (A wait that another device began shows at once.)
  useEffect(() => void lock.readState().catch(() => undefined), [lock]);
  return (
    <div className="jr-lock">
      {veil}
      <div className="jr-lock-card panel">
        <span className="jr-lock-ic">
          <Icon name="lock" size={24} />
        </span>
        <b className="jr-lock-t">{name} is locked</b>
        <PinBox lock={lock} onPin={lock.unlock} />
        <button className="jr-forgot" onClick={() => lock.flow.set({ kind: 'forgot' })}>
          Forgot PIN?
        </button>
      </div>
    </div>
  );
}

const differ: PinAnswer = { ok: false, left: -1, wait: 0, text: 'The two PINs differ. Once more.' };

/** The dialog of the PIN of this lock that shows (the plugin puts it into the slot `overlay`). */
export function PinDialogs({ lock }: { lock: PinLock }) {
  const flow = useSignal(lock.flow);
  // (A flow that starts again starts at its first step.)
  return flow ? <FlowDialog key={flow.kind} lock={lock} flow={flow} /> : null;
}

function FlowDialog({ lock, flow }: { lock: PinLock; flow: PinFlow }) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  // A field behind the dialog that still has the caret gives it up: the PIN is not typed into it.
  useEffect(() => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && !el.closest('.dialog-backdrop')) el.blur();
  }, []);
  /** The PIN there is (change), and the new one as typed the first time. */
  const kept = useRef({ current: '', next: '' });
  const close = () => lock.flow.set(null);
  const done = (text: string) => (out: PinAnswer) => {
    if (out.ok) {
      close();
      toast(text);
    } else if (out.left < 0) {
      // Not a wrong PIN (the two differ, no connection): said in a line, and the new PIN once more.
      if (out.text) toast(out.text, true);
      setStep(flow.kind === 'change' ? 1 : 0);
    }
    return out;
  };

  if (flow.kind === 'forgot') {
    const go = () => {
      setBusy(true);
      lock.forgotPin().then(
        (where) => where === 'here' && lock.flow.set({ kind: 'set', reset: true }),
        (err: unknown) => {
          setBusy(false);
          toast(err instanceof Error && !(err instanceof ApiError && !err.status) ? err.message : 'Bento cannot be reached. Try again.', true);
        },
      );
    };
    return (
      <Dialog title="Forgot PIN" onClose={close}>
        <p>{isOnPc(email.value) ? 'Windows asks whether it is you, then you can set a new PIN.' : 'Sign in to Bento again to set a new PIN.'} Nothing of {lock.name} is lost.</p>
        <div className="actions">
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" autoFocus disabled={busy} onClick={go}>
            {isOnPc(email.value) ? 'Go on' : 'Sign in'}
          </button>
        </div>
      </Dialog>
    );
  }

  // The steps of this flow: the title of each, and what its four numbers do.
  const first = (pin: string): Promise<PinAnswer> => {
    kept.current.next = pin;
    setStep((s) => s + 1);
    return Promise.resolve({ ok: true });
  };
  const again = (how: () => { current?: string; reset?: boolean }, said: string) => (pin: string) =>
    pin !== kept.current.next ? Promise.resolve(done('')(differ)) : lock.setPin(pin, how()).then(done(said));
  const steps: { title: string; onPin: (pin: string) => Promise<PinAnswer> }[] =
    flow.kind === 'set'
      ? [
          { title: 'New PIN', onPin: first },
          { title: 'Repeat the PIN', onPin: again(() => ({ reset: flow.reset }), 'The PIN is set.') },
        ]
      : flow.kind === 'change'
        ? [
            {
              title: 'Current PIN',
              onPin: (pin) =>
                lock.checkPin(pin).then((out) => {
                  if (out.ok) {
                    kept.current.current = pin;
                    setStep(1);
                  }
                  return out;
                }),
            },
            { title: 'New PIN', onPin: first },
            { title: 'Repeat the PIN', onPin: again(() => ({ current: kept.current.current }), 'The PIN is changed.') },
          ]
        : flow.kind === 'off'
          ? [{ title: 'Current PIN', onPin: (pin) => lock.setPin(null, { current: pin }).then((out) => (out.ok ? done(`${lock.name} has no lock now.`)(out) : out)) }]
          : [{ title: flow.title, onPin: (pin) => flow.run(pin).then((out) => (out.ok && close(), out)) }];
  const at = steps[Math.min(step, steps.length - 1)];
  return (
    <Dialog title={at.title} onClose={close}>
      <div className="pin-dialog">
        <PinBox key={step} lock={lock} onPin={at.onPin} />
      </div>
    </Dialog>
  );
}
