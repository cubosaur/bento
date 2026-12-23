import { android } from '../../lib/android';
import { Signal } from '../../lib/signal';
import { addDevice, deviceAdded, dropDevice, lock, unlockDevice, type PinAnswer } from './store';

/* The fingerprint of the phone as a way into the journal (the Android app).
 * The PIN stays the way in everywhere, and the only one after a change of
 * the PIN.
 *
 * Turning it on (with the journal open): the server makes a secret for this phone, and the app
 * keeps it encrypted with a key of the phone that only a fingerprint releases (gen/android:
 * Fingerprint.kt, the Android Keystore). To open, the app asks for the fingerprint, gives the
 * secret back, and the server opens the journal for it. The page keeps only the id of the
 * device, to know that this phone has it. A browser and the Windows app have no such bridge:
 * nothing of this shows there. */

const KEY = 'bento.journal.finger';
const bridge = android?.finger?.bind(android);

/** This app can ask for a fingerprint at all. */
export const fingerHere = !!bridge;

/** The id this phone has at the server, when the fingerprint is on here. */
export const fingerId = new Signal<string | null>(localStorage.getItem(KEY));

function keep(id: string | null): void {
  fingerId.set(id);
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    /* held until the page is closed */
  }
}

/** 'yes': a fingerprint is set up on the phone; 'none': the phone can, but none is set up;
 *  'no': it cannot (or this is not the app). */
export async function fingerCan(): Promise<'yes' | 'none' | 'no'> {
  if (!bridge) return 'no';
  const can = await bridge('can', '').catch(() => 'no');
  return can === 'yes' || can === 'none' ? can : 'no';
}

/** The fingerprint opens the journal on this phone right now (the server still knows the device). */
export const fingerOn = (): boolean => !!bridge && !!fingerId.value && lock.value.devices.includes(fingerId.value);

/** Turn it on: with the journal open, or with the PIN. False: the fingerprint was not given, or
 *  the phone refused. A wrong PIN throws what the server said (store.ts: answer). */
export async function fingerEnable(pin?: string): Promise<boolean> {
  if (!bridge) return false;
  const { id, secret } = await addDevice(pin);
  const kept = await bridge('keep', `${id}:${secret}`).catch(() => '');
  if (kept !== 'ok') {
    void dropDevice(id);
    return false;
  }
  deviceAdded(id);
  keep(id);
  return true;
}

export async function fingerDisable(): Promise<void> {
  const id = fingerId.value;
  keep(null);
  void bridge?.('forget', '').catch(() => undefined);
  if (id) await dropDevice(id);
}

/** Ask for the fingerprint and open the journal. Not given: `left` is -1 without a text. */
export async function fingerUnlock(): Promise<PinAnswer> {
  if (!bridge || !fingerId.value) return { ok: false, left: -1, wait: 0 };
  const got = await bridge('ask', '').catch(() => '');
  const at = got.indexOf(':');
  if (at < 1) {
    // "gone": the key of the phone is no more (a new fingerprint was added there): off, use the PIN.
    if (got === 'gone') keep(null);
    return { ok: false, left: -1, wait: 0, text: got === 'gone' ? 'The fingerprints of this phone changed. Use the PIN, and turn Fingerprint on again.' : undefined };
  }
  const out = await unlockDevice(got.slice(0, at), got.slice(at + 1));
  // The server does not know this phone any more (the PIN changed): the PIN is the way.
  if (!out.ok && out.left < 0 && out.text?.startsWith('This phone')) keep(null);
  return out;
}
