// A test installer to look at the pages of the installer of the Windows app, in both looks,
// without installing anything (desktop/src-tauri/windows/look.nsh).
//
//   node scripts/installer-look.mjs
//
// It takes the installer script that the last build of the Windows app left behind
// (desktop/src-tauri/target/release/nsis/x64/installer.nsi: so build once before), and makes a
// copy that has the same pages and the same look but does nothing: no file is copied, nothing
// is written to the registry, no shortcut is made, the installed Bento is not asked, started or
// removed. Its sections only count, slowly, so the bar can be seen. The page "already
// installed" always shows. The result:
//
//   desktop/src-tauri/target/look-test/BentoLookTest.exe            /LOOK=dark or /LOOK=light
//   desktop/src-tauri/target/look-test/BentoLookTest-remove.exe     (written by the first one
//       when its bar runs: the pages of Remove)
//
// scripts/installer-shots.ps1 walks through the pages and saves a picture of each.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'desktop/src-tauri/target/release/nsis/x64/installer.nsi');
const outDir = path.join(root, 'desktop/src-tauri/target/look-test');
const stop = (text) => {
  console.error(`STOP: ${text}`);
  process.exit(1);
};
if (!fs.existsSync(src)) stop(`no ${src}: build the Windows app once (npm run desktop:build).`);
const makensis = path.join(process.env.LOCALAPPDATA ?? '', 'tauri', 'NSIS', 'makensis.exe');
if (!fs.existsSync(makensis)) stop(`no ${makensis}.`);

let nsi = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');

/** Replace the body of `Section name` or `Function name` (up to its End) with `body`. */
function body(kind, name, text) {
  const start = `${kind} ${name}\n`;
  const end = `\n${kind}End`;
  const at = nsi.indexOf(start);
  if (at < 0) stop(`no "${kind} ${name}" in the installer script: Tauri changed it; look at this tool again.`);
  const to = nsi.indexOf(end, at);
  nsi = nsi.slice(0, at + start.length) + text + nsi.slice(to);
}
function swap(from, to) {
  if (!nsi.includes(from)) stop(`no "${from.slice(0, 60)}" in the installer script: Tauri changed it; look at this tool again.`);
  nsi = nsi.replace(from, to);
}

const count = (word) => Array.from({ length: 24 }, (_, i) => `  DetailPrint "${word} file ${i + 1}"\n  Sleep 180`).join('\n');
const win = (p) => p.replace(/\//g, '\\');

// Nothing is fetched, copied, written or removed.
body('Section', 'WebView2', '');
body('Section', 'Install', `${count('Copying')}\n  WriteUninstaller "$EXEDIR\\BentoLookTest-remove.exe"\n  ShowWindow $mui.Button.Next \${SW_SHOW}\n  SetAutoClose true`);
body('Section', 'Uninstall', `${count('Removing')}\n  ShowWindow $mui.Button.Next \${SW_SHOW}\n  SetAutoClose true`);
// The installed Bento is not started, and no shortcut is made.
body('Function', 'RunMainBinary', '');
body('Function', 'CreateOrUpdateStartMenuShortcut', '');
body('Function', 'CreateOrUpdateDesktopShortcut', '');
// "Already installed" always shows (as for an older version), and its choice does nothing:
// above all it never starts the uninstaller of the installed Bento.
body('Function', 'PageLeaveReinstall', '');
swap('${IfThen} "$R0$R1" == "" ${|} Abort ${|}', '');
swap('nsis_tauri_utils::SemverCompare "${VERSION}" $R0\n  Pop $R0\n\n  ; Read the install choice header', 'StrCpy $R0 1\n\n  ; Read the install choice header');
// Our words, and where the test installer goes.
nsi = nsi.replace(/!include "[^"\n]*\\nsis\\x64\\English\.nsh"/, `!include "${win(path.join(root, 'desktop/src-tauri/windows/English.nsh'))}"`);
swap('!define OUTFILE "nsis-output.exe"', `!define OUTFILE "${win(path.join(outDir, 'BentoLookTest.exe'))}"`);
if (!nsi.includes('windows\\English.nsh')) stop('the words file was not put in.');

fs.mkdirSync(outDir, { recursive: true });
const file = path.join(path.dirname(src), 'look-test.nsi');
// (The page "Where is your data?" always shows.)
fs.writeFileSync(file, `!define BENTO_LOOK_TEST\n${nsi.replace(/^﻿/, '')}`.replace(/\n/g, '\r\n'));
const r = spawnSync(makensis, ['/V2', '/INPUTCHARSET', 'UTF8', file], { cwd: path.dirname(src), stdio: 'inherit' });
if (r.status !== 0) stop('makensis failed.');
console.log(`ok: ${path.join(outDir, 'BentoLookTest.exe')}`);
