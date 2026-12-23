/* access.ts — verify a Cloudflare Access JWT. This file IS the gate.
 *
 * Cloudflare Access already refuses anyone who is not signed in, at the edge,
 * for the address of Bento. This check exists anyway because Access protects
 * the HOSTNAME and this protects the WORKER, which holds all data. A route left
 * unprotected, a policy edited by accident, or another hostname bound to the
 * same script all end here rather than at the data.
 *
 * ⚠️ EVERYTHING HERE FAILS CLOSED. Anything that is not a complete, signed,
 * in-date token for the configured audience throws.
 *
 * Checked in order: header present and three base64url parts; alg RS256 with a
 * kid; kid in the team's JWKS; RS256 signature; iss; aud; exp / nbf; optionally
 * the email against ACCESS_ALLOWED_EMAILS. The signature is verified before any
 * claim is read. The CF_Authorization cookie is deliberately not accepted.
 */

export const ACCESS_HEADER = 'Cf-Access-Jwt-Assertion';

const CLOCK_SKEW_S = 60;
const JWKS_TTL_MS = 60 * 60 * 1000;
const JWKS_MIN_REFETCH_MS = 60 * 1000;
const MAX_TOKEN_BYTES = 8192;

export class AccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccessError';
  }
}

function b64urlToBytes(segment: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(segment)) throw new AccessError('the token is not base64url');
  const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  let binary: string;
  try {
    binary = atob(b64 + pad);
  } catch {
    throw new AccessError('the token is not base64url');
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function b64urlToJson(segment: string, what: string): Record<string, unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(b64urlToBytes(segment)));
  } catch {
    throw new AccessError(`the token's ${what} is not JSON`);
  }
}

interface Jwk {
  kty?: string;
  kid?: string;
  n?: string;
  e?: string;
  alg?: string;
}

async function importJwk(jwk: Jwk): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: false }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

export interface VerifierOptions {
  teamDomain?: string;
  aud?: string;
  allowedEmails?: string[];
  /** For a test without a network; the Worker never passes these. */
  fetchImpl?: typeof fetch;
  nowSeconds?: () => number;
  monotonicMs?: () => number;
}

export interface Verifier {
  verify(token: string | null): Promise<Record<string, unknown>>;
}

export function createVerifier(options: VerifierOptions): Verifier {
  const teamDomain = String(options.teamDomain || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  const aud = String(options.aud || '').trim();
  const fetchImpl = options.fetchImpl || ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const nowSeconds = options.nowSeconds || (() => Math.floor(Date.now() / 1000));
  const monotonicMs = options.monotonicMs || (() => Date.now());

  // ⚠️ Unset config is a refusal, not a default.
  if (!teamDomain || !aud) {
    return {
      async verify() {
        throw new AccessError('Bento is not configured: ACCESS_TEAM_DOMAIN and ACCESS_AUD must both be set in wrangler.jsonc');
      },
    };
  }

  const issuer = `https://${teamDomain}`;
  const certsUrl = `${issuer}/cdn-cgi/access/certs`;
  const allowed = (options.allowedEmails || []).map((e) => String(e).trim().toLowerCase()).filter(Boolean);

  let keys: Map<string, CryptoKey> | null = null;
  let fetchedAtMs = 0;
  let inflight: Promise<Map<string, CryptoKey>> | null = null;

  async function fetchKeys(): Promise<Map<string, CryptoKey>> {
    const res = await fetchImpl(certsUrl, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new AccessError(`could not read the Access signing keys (${res.status})`);
    const body = (await res.json()) as { keys?: Jwk[] };
    const map = new Map<string, CryptoKey>();
    for (const jwk of Array.isArray(body?.keys) ? body.keys : []) {
      if (!jwk || jwk.kty !== 'RSA' || !jwk.kid || !jwk.n || !jwk.e) continue;
      if (jwk.alg && jwk.alg !== 'RS256') continue;
      try {
        map.set(String(jwk.kid), await importJwk(jwk));
      } catch {
        /* one unusable key must not poison the others */
      }
    }
    if (!map.size) throw new AccessError('the Access signing key set is empty');
    return map;
  }

  async function refresh(): Promise<Map<string, CryptoKey>> {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const map = await fetchKeys();
        keys = map;
        fetchedAtMs = monotonicMs();
        return map;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  async function keyFor(kid: string): Promise<CryptoKey> {
    if (!keys || monotonicMs() - fetchedAtMs > JWKS_TTL_MS) await refresh();
    let key = keys!.get(kid);
    if (key) return key;
    // An unknown kid is what a key rotation looks like; refetch, at most once a minute.
    if (monotonicMs() - fetchedAtMs >= JWKS_MIN_REFETCH_MS) {
      await refresh();
      key = keys!.get(kid);
      if (key) return key;
    }
    throw new AccessError('the token was signed with an unknown key');
  }

  async function verify(token: string | null): Promise<Record<string, unknown>> {
    if (typeof token !== 'string' || !token) throw new AccessError(`no ${ACCESS_HEADER} header`);
    if (token.length > MAX_TOKEN_BYTES) throw new AccessError('the token is implausibly long');
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) throw new AccessError('the token is not a three-part JWT');

    const header = b64urlToJson(parts[0], 'header');
    if (header.alg !== 'RS256') throw new AccessError(`the token is not RS256 (alg was ${JSON.stringify(header.alg)})`);
    if (typeof header.kid !== 'string' || !header.kid) throw new AccessError('the token has no kid');

    const key = await keyFor(header.kid);
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), signed);
    if (!ok) throw new AccessError('the token signature does not verify');

    // Only now is anything in the payload allowed to matter.
    const claims = b64urlToJson(parts[1], 'payload');
    if (claims.iss !== issuer) throw new AccessError(`the token was issued by ${JSON.stringify(claims.iss)}, not ${issuer}`);
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!auds.some((a) => a === aud)) throw new AccessError('the token is for a different Access application');

    const now = nowSeconds();
    if (typeof claims.exp !== 'number') throw new AccessError('the token has no exp');
    if (now > claims.exp + CLOCK_SKEW_S) throw new AccessError('the Access session has expired');
    if (claims.nbf != null) {
      if (typeof claims.nbf !== 'number') throw new AccessError('the token has a malformed nbf');
      if (now + CLOCK_SKEW_S < claims.nbf) throw new AccessError('the token is not valid yet');
    }

    if (allowed.length) {
      const email = String(claims.email || '')
        .trim()
        .toLowerCase();
      if (!email || !allowed.includes(email)) throw new AccessError(`${email || 'that identity'} is not on ACCESS_ALLOWED_EMAILS`);
    }
    return claims;
  }

  return { verify };
}
