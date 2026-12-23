/* What is behind a PIN and is written on a device without a connection (the journal, Health) is
 * sealed there with the public key of this server (src/lib/seal.ts), so nobody at that device can
 * read it, not even with the PIN. Only the server opens it: ECDH (P-256) with a new key for each
 * box, HKDF, AES-GCM. The private key is in `meta`, key `seal`; it is in no export and in no backup. */

export interface Box {
  /** The key of this box (its public half). */
  k: string;
  iv: string;
  d: string;
}

export interface SealKey {
  priv: JsonWebKey;
  pub: string;
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const b64 = (bytes: ArrayBuffer): string => {
  const all = new Uint8Array(bytes);
  let out = '';
  // (Not all at once: a call has only so many arguments.)
  for (let i = 0; i < all.length; i += 8192) out += String.fromCharCode(...all.subarray(i, i + 8192));
  return btoa(out);
};
const bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function newSealKey(): Promise<SealKey> {
  const pair = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  return { priv: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey, pub: b64((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer) };
}

/** The one secret both sides work out, as a key for one box. */
async function secretOf(priv: CryptoKey, pub: CryptoKey, k: Uint8Array<ArrayBuffer>, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const secret = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: k, info: new TextEncoder().encode('bento') }, secret, { name: 'AES-GCM', length: 256 }, false, [use]);
}

/** For another server of the person (move.ts): only the one with this public key can open it. */
export async function sealFor(pub: string, what: object): Promise<Box> {
  const theirs = await crypto.subtle.importKey('raw', bytes(pub), CURVE, false, []);
  const pair = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  const k = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const d = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await secretOf(pair.privateKey, theirs, k, 'encrypt'), new TextEncoder().encode(JSON.stringify(what)));
  return { k: b64(k.buffer), iv: b64(iv.buffer), d: b64(d) };
}

/** What is in the box; null: it was not made for this server, or it was changed. */
export async function openBox(key: SealKey, box: Box): Promise<Record<string, unknown> | null> {
  try {
    const priv = await crypto.subtle.importKey('jwk', key.priv, CURVE, false, ['deriveBits']);
    const pub = await crypto.subtle.importKey('raw', bytes(box.k), CURVE, false, []);
    const aes = await secretOf(priv, pub, bytes(box.k), 'decrypt');
    const said: unknown = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, aes, bytes(box.d))));
    return said && typeof said === 'object' ? (said as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
