// A stand-in for Garmin on this PC, to try Fitness with your own watch in the local test server without
// the key going anywhere: node scripts/garmin-proxy.mjs
//
// The test server asks this one (npm run dev -- --port 8788 --var GARMIN_HOST:http://127.0.0.1:8799;
// worker/index.ts takes that only in local development), and this one asks Garmin with the key of
// %USERPROFILE%\.config\garmin\connect-personal-api-key. In Bento any text of 16 letters is the key
// then ("local-test-key-0000"). Only reading, only on 127.0.0.1. It prints the paths it was asked
// for, never the key, a token or an answer.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HOST = 'https://personal.connectapi.garmin.com';
const PORT = 8799;
const TOKEN = '/personalapitoken-service/personal-api/personal-api-key/token';

let key = '';
try {
  key = readFileSync(join(homedir(), '.config', 'garmin', 'connect-personal-api-key'), 'utf8').trim();
} catch {
  // (The message below.)
}
if (!key) {
  console.error('No Garmin key. It is the Personal API key of a Garmin Connect account.');
  process.exit(1);
}

let token = null;
const signIn = async () => {
  const res = await fetch(HOST + TOKEN, { method: 'POST', headers: { Authorization: `ApiKey ${key}` } });
  if (!res.ok) throw new Error(`Garmin did not take the key (${res.status})`);
  return (await res.text()).trim();
};

createServer(async (req, res) => {
  const say = (status, body, type = 'application/json') => res.writeHead(status, { 'Content-Type': type }).end(body);
  try {
    if (req.method === 'POST' && req.url === TOKEN) {
      console.log('token');
      // Not the real one: a made-up one that looks like it.
      return say(200, `local.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString('base64url')}.token`, 'text/plain');
    }
    if (req.method !== 'GET' || !/^\/[a-z0-9]+-service\//.test(req.url ?? '')) return say(405, '{}');
    token ??= signIn();
    const got = await fetch(HOST + req.url, { headers: { Authorization: `Bearer ${await token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    console.log(got.status, req.url);
    if (got.status === 401) token = null;
    if (got.status === 204) return res.writeHead(204).end();
    return say(got.status, Buffer.from(await got.arrayBuffer()));
  } catch (e) {
    token = null;
    console.log('failed', req.url, e.name);
    return say(502, '{}');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Garmin stands in on http://127.0.0.1:${PORT}`));
