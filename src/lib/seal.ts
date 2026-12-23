import { bootSignal } from './boot';
import { queue } from './outbox';
import { Signal } from './signal';

/* What is behind a PIN is never written on this device as it is. Without a connection it goes into
 * the list of changes sealed with the public key of the server (worker/seal.ts): this page can
 * close such a box, and only the server can open it. */

const key = new Signal({ pub: '' });
bootSignal('seal', key, { empty: (k) => !k.pub });

/** The server gave its key before: something can be written without a connection. */
export const canSeal = (): boolean => !!key.value.pub && !!crypto.subtle;

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const b64 = (bytes: ArrayBuffer): string => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s);
};
const bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function seal(what: object): Promise<{ k: string; iv: string; d: string }> {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
  const mine = await crypto.subtle.exportKey('raw', pair.publicKey);
  const theirs = await crypto.subtle.importKey('raw', bytes(key.value.pub), CURVE, false, []);
  const secret = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, pair.privateKey, 256), 'HKDF', false, ['deriveKey']);
  const aes = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: mine, info: new TextEncoder().encode('bento') }, secret, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { k: b64(mine), iv: b64(iv.buffer), d: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(JSON.stringify(what)))) };
}

/** Put it on the list, sealed. `name`: what it is; a later one of the same name takes its place.
 *  Resolves once it is on the list. `then` hears whether the server has it. */
export async function queueSealed(name: string, to: 'journal' | 'cycle', what: object, then?: (saved: boolean) => void): Promise<void> {
  const box = await seal(what);
  void queue(`sealed:${name}`, { method: 'POST', path: `/api/sealed/${to}`, body: { box } }, then);
}
