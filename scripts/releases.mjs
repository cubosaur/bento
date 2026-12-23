// The releases of Bento on GitHub. There are two kinds, and a version is built only once:
//
//   next     every version as soon as it is made (.github/workflows/build.yml): always the same one
//            release, with the files of the newest version    apps with "Receive immediate updates"
//   v2.3.0   once a week (weekly.yml), the files of a version that is at least a day old
//                                                             everyone (the "latest" of GitHub)
//
//   node scripts/releases.mjs look            "version=2.3.0" when the version here is newer than next
//   node scripts/releases.mjs next <folder>   a version that was just made -> next
//   node scripts/releases.mjs stable          a day old -> a release of its own, for everyone
//   node scripts/releases.mjs stable --now    the one in next, however new it is
//   ... --dry                                 says what it would do, and changes nothing
//
// It works through `gh`, with GH_TOKEN and GH_REPO. An installer is good only with the signature
// in its update.json, which also says the address of the installer and the commit it was built from.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newer, notes } from './release-notes.mjs';

const REPO = process.env.GH_REPO || 'cubosaur/bento';
const FILES = ['Bento-setup.exe', 'Bento.apk', 'update.json'];
const DAY_MS = 24 * 60 * 60 * 1000;
const NEXT = 'Every version as soon as it is made, for apps with **Receive immediate updates** (Settings, About). To download Bento, take the latest release.';

const [what, folder] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const dry = process.argv.includes('--dry');
const say = (text) => console.error(text);
const stop = (text) => {
  say(`::error::${text}`);
  process.exit(1);
};
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, GH_REPO: REPO } });
/** What changes something: only said when it is a try. */
const change = (...args) => (dry ? say(`would run: gh ${args.join(' ').replace(/\s+/g, ' ').slice(0, 220)}`) : gh(...args));

/** A release ('': the one for everyone), or null. An answer other than "no such thing" is no answer:
 *  then it stops. */
function release(tag) {
  const r = spawnSync('gh', ['api', `repos/${REPO}/releases/${tag ? `tags/${tag}` : 'latest'}`], { encoding: 'utf8' });
  if (r.status === 0) return JSON.parse(r.stdout);
  if (/HTTP 404/.test(r.stderr)) return null;
  return stop(`GitHub does not say what is in ${tag || 'the latest release'}: ${r.stderr.trim()}`);
}
/** Its version ('0.0.0': there is none yet). */
function versionOf(tag) {
  if (!release(tag)?.assets.some((a) => a.name === 'update.json')) return '0.0.0';
  return JSON.parse(gh('release', 'download', ...(tag ? [tag] : []), '-p', 'update.json', '-O', '-')).version;
}

const newFolder = () => mkdtempSync(path.join(os.tmpdir(), 'bento-'));
/** The files of the newest version that was made at least a day ago (the builds keep them for 30
 *  days), or null. */
function dayOld() {
  const runs = JSON.parse(gh('run', 'list', '-w', 'build.yml', '-b', 'main', '-s', 'success', '-L', '60', '--json', 'databaseId,updatedAt'));
  for (const run of runs.filter((r) => Date.now() - Date.parse(r.updatedAt) >= DAY_MS)) {
    // (A push without a new version is a run too, but it made nothing.)
    const { artifacts } = JSON.parse(gh('api', `repos/${REPO}/actions/runs/${run.databaseId}/artifacts`));
    const good = ['windows', 'android'].every((name) => artifacts.some((a) => a.name === name && !a.expired));
    if (!good) continue;
    const dir = newFolder();
    for (const name of ['windows', 'android']) gh('run', 'download', String(run.databaseId), '-n', name, '-D', dir);
    return dir;
  }
  return null;
}
function fromNext() {
  const dir = newFolder();
  gh('release', 'download', 'next', '-D', dir);
  return dir;
}

/** What update.json says there, after a look that all is there. */
function told(dir) {
  for (const f of FILES) if (!existsSync(path.join(dir, f))) stop(`${f} is missing.`);
  const update = JSON.parse(readFileSync(path.join(dir, 'update.json'), 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(update.version) || !/^[0-9a-f]{40}$/.test(update.commit ?? '')) stop('update.json does not say its version and its commit.');
  return update;
}
/** The same files have another address in each release, and are new since another version. */
function readdress(dir, update, tag, since) {
  update.platforms['windows-x86_64'].url = `https://github.com/${REPO}/releases/download/${tag}/Bento-setup.exe`;
  update.notes = notes(update.version, { since, windows: true });
  writeFileSync(path.join(dir, 'update.json'), `${JSON.stringify(update, null, 2)}\n`);
}

if (what === 'look') {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  const there = versionOf('next');
  const go = newer(version, there);
  say(go ? `Bento ${version} is new (the newest one was ${there}).` : `Nothing to make: this is ${version}, and the newest one is ${there}.`);
  console.log(`version=${go ? version : ''}`);
} else if (what === 'next') {
  if (!folder) stop('which folder?');
  const update = told(folder);
  readdress(folder, update, 'next', versionOf('next'));
  if (!release('next')) change('release', 'create', 'next', '--prerelease', '--latest=false', '--target', update.commit, '--title', 'The newest version', '--notes', NEXT);
  // (update.json last: an app never hears of a version before its files are there.)
  for (const f of FILES) change('release', 'upload', 'next', path.join(folder, f), '--clobber');
  const everyone = versionOf('');
  change('release', 'edit', 'next', '--title', `The newest version: Bento ${update.version}`, '--notes', `${NEXT}\n\nNew since Bento ${everyone}:\n\n${notes(update.version, { since: everyone })}`);
  // The tag is only for people (the source code next to the files): the version is good without it.
  try {
    change('api', '-X', 'PATCH', `repos/${REPO}/git/refs/tags/next`, '-f', `sha=${update.commit}`, '-F', 'force=true', '--silent');
  } catch {
    say('::warning::the tag next still points to an older commit.');
  }
  say(`Bento ${update.version} is the newest version.`);
} else if (what === 'stable') {
  const has = versionOf('');
  const dir = process.argv.includes('--now') ? (newer(versionOf('next'), has) ? fromNext() : null) : dayOld();
  const update = dir && told(dir);
  if (!update || !newer(update.version, has)) say(`Nothing new for everyone: they have Bento ${has}.`);
  else {
    const tag = `v${update.version}`;
    readdress(dir, update, tag, has);
    // (It shows only once all files are in it.)
    change('release', 'create', tag, ...FILES.map((f) => path.join(dir, f)), '--target', update.commit, '--latest', '--title', `Bento ${update.version}`, '--notes', notes(update.version, { since: has }));
    say(`Bento ${update.version} is the release for everyone.`);
  }
} else stop('look, next <folder> or stable?');
