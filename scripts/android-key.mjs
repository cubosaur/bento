// Makes the key that signs the Android app: a PKCS12 file, and next to it <file>.pass with a
// password made at random. Without this key a new app cannot replace the installed one. It is made
// once: a key that is there is never replaced, and nothing of it is printed.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const KEY_ALIAS = 'bento';

/** openssl: of the system, or the one Git for Windows brings. */
function openssl() {
  const places = ['openssl', path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'mingw64', 'bin', 'openssl.exe')];
  const found = places.find((p) => spawnSync(p, ['version']).status === 0);
  if (!found) throw new Error('no openssl here (Git for Windows brings one).');
  return found;
}

export function makeAndroidKey(file) {
  const pass = `${file}.pass`;
  if (fs.existsSync(file) || fs.existsSync(pass)) throw new Error(`there is a key already (${file}): it is never replaced.`);
  const tool = openssl();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bento-key-'));
  try {
    const word = crypto.randomBytes(30).toString('base64url');
    fs.writeFileSync(pass, word, { mode: 0o600 });
    const run = (args) => {
      const r = spawnSync(tool, args, { encoding: 'utf8', env: { ...process.env, BENTO_WORD: word } });
      if (r.status !== 0) throw new Error(`the key was not made: ${r.stderr}`);
    };
    const [key, cert] = [path.join(work, 'key.pem'), path.join(work, 'cert.pem')];
    run(['req', '-x509', '-newkey', 'rsa:4096', '-sha256', '-days', '36500', '-subj', '/CN=Bento', '-keyout', key, '-out', cert, '-passout', 'env:BENTO_WORD']);
    run(['pkcs12', '-export', '-name', KEY_ALIAS, '-inkey', key, '-in', cert, '-passin', 'env:BENTO_WORD', '-passout', 'env:BENTO_WORD', '-out', file]);
  } catch (e) {
    // Nothing half made stays behind.
    fs.rmSync(file, { force: true });
    fs.rmSync(pass, { force: true });
    throw e;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
