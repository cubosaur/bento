// Sets the version of a round in one step.
//
//   npm run set-version                 the next revision (1.84 -> 1.85)
//   npm run set-version -- 1.90         that version
//
// A version is one number for all of Bento: package.json with package-lock.json, the Windows app
// (desktop/src-tauri/tauri.conf.json: it carries the page and the server) and the Android app
// (android/src-tauri/tauri.conf.json: version, and versionCode = major x 10000 + revision x 100 +
// patch). It also sets the head of today's section of CHANGELOG.md ("## 6 December 2026 - Version
// 2.3"; a new section when today has none). The entries of the change log are written by hand.

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const asked = args.find((a) => !a.startsWith('--'));

const read = (path) => readFileSync(path, 'utf8');
/** Replaces the first `"version": "…"` of a JSON file in its text, so its layout stays. */
const setJsonVersion = (path, version) => {
  const text = read(path);
  const next = text.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
  if (next === text && !text.includes(`"version": "${version}"`)) throw new Error(`no "version" in ${path}`);
  writeFileSync(path, next);
};

const pkg = JSON.parse(read('package.json'));
const [major, rev] = pkg.version.split('.').map(Number);
let version;
if (!asked || asked === 'next') version = `${major}.${rev + 1}.0`;
else if (/^\d+\.\d+$/.test(asked)) version = `${asked}.0`;
else if (/^\d+\.\d+\.\d+$/.test(asked)) version = asked;
else {
  console.error(`Not a version: ${asked} (give 1.85, or nothing for the next one)`);
  process.exit(1);
}
const [vMajor, vRev, vPatch] = version.split('.').map(Number);
const short = `${vMajor}.${vRev}`;

// The page.
setJsonVersion('package.json', version);
console.log(`package.json        ${pkg.version} -> ${version}`);
const lock = spawnSync('npm install --package-lock-only --no-audit --no-fund', { stdio: 'ignore', shell: true });
if (lock.status !== 0) {
  console.error('npm install --package-lock-only failed: run it by hand.');
  process.exit(1);
}
console.log(`package-lock.json   ${version}`);

// The apps.
setJsonVersion('desktop/src-tauri/tauri.conf.json', version);
const android = 'android/src-tauri/tauri.conf.json';
setJsonVersion(android, version);
const code = vMajor * 10000 + vRev * 100 + vPatch;
writeFileSync(android, read(android).replace(/("versionCode"\s*:\s*)\d+/, `$1${code}`));
console.log(`The apps            ${version} (versionCode ${code})`);

// The head of today's section of the change log.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const now = new Date();
const today = `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
const log = read('CHANGELOG.md');
const first = log.search(/^## /m);
if (first < 0) throw new Error('CHANGELOG.md has no section');
const headEnd = log.indexOf('\n', first);
const head = log.slice(first, headEnd);
const newHead = `## ${today} - Version ${short}`;
const nextLog = head.startsWith(`## ${today} - `)
  ? log.slice(0, first) + newHead + log.slice(headEnd)
  : log.slice(0, first) + `${newHead}\n\n` + log.slice(first);
writeFileSync('CHANGELOG.md', nextLog);
console.log(`CHANGELOG.md        ${newHead}`);

console.log(`\nStill by hand: the entries of ${short} in CHANGELOG.md.`);
