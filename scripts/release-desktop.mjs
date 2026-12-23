// Builds and signs the installer of the Windows app, with the update.json that the installed apps
// ask for (desktop/src-tauri/src/update.rs). .github/workflows/release.yml runs it and publishes.
//
//   npm run desktop:release
//
// In desktop/release: Bento-setup.exe and update.json. The key that signs is in the file
// BENTO_UPDATE_KEY names (without: ~/.config/bento/updater.key), and its password in
// BENTO_UPDATE_KEY_PASSWORD. Its public half is in desktop/src-tauri/tauri.conf.json: an app takes
// only what was signed with it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notes } from './release-notes.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KEY = process.env.BENTO_UPDATE_KEY || path.join(os.homedir(), '.config', 'bento', 'updater.key');
const tauri = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
const stop = (text) => {
  console.error(`STOP: ${text}`);
  process.exit(1);
};
function run(argv, quiet = false) {
  const r = spawnSync(process.execPath, [tauri, ...argv], { cwd: path.join(root, 'desktop'), stdio: quiet ? 'pipe' : 'inherit', encoding: 'utf8' });
  if (r.status !== 0) stop(`tauri ${argv.slice(0, 2).join(' ')} failed.`);
}

const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const conf = JSON.parse(fs.readFileSync(path.join(root, 'desktop/src-tauri/tauri.conf.json'), 'utf8'));
if (conf.version !== version) stop(`Bento is ${version} and its Windows app ${conf.version}: npm run set-version.`);
if (!fs.existsSync(KEY)) stop(`no update key at ${KEY}.`);

const out = path.join(root, 'desktop', 'release');
const exe = path.join(out, 'Bento-setup.exe');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
run(['build']);
fs.copyFileSync(path.join(root, 'desktop/src-tauri/target/release/bundle/nsis', `Bento_${version}_x64-setup.exe`), exe);
run(['signer', 'sign', '-f', KEY, '-p', process.env.BENTO_UPDATE_KEY_PASSWORD ?? '', exe], true);
const signature = fs.readFileSync(`${exe}.sig`, 'utf8').trim();
fs.rmSync(`${exe}.sig`);
fs.writeFileSync(
  path.join(out, 'update.json'),
  `${JSON.stringify({ version, notes: notes(version, { windows: true }), pub_date: new Date().toISOString(), platforms: { 'windows-x86_64': { signature, url: `https://github.com/cubosaur/bento/releases/download/v${version}/Bento-setup.exe` } } }, null, 2)}\n`,
);
console.log(`Bento ${version}: ${(fs.statSync(exe).size / 1e6).toFixed(1)} MB in desktop/release`);
