// The text of a version from CHANGELOG.md, for GitHub and for the update of the Windows app.
//
//   node scripts/release-notes.mjs 2.3.0                 what came with it
//   node scripts/release-notes.mjs 2.3.0 --since 2.0.0   with all versions after 2.0
//   node scripts/release-notes.mjs 2.3.0 --windows       without what is only for Android
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Is version a after version b? */
export function newer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

export function notes(version, { since, windows = false } = {}) {
  const log = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const short = version.split('.').slice(0, 2).join('.');
  const after = since?.split('.').slice(0, 2).join('.');
  // (Each entry starts with its version, and a group of them with its name: `NEW`.)
  const groups = new Map(['NEW', 'IMPROVED', 'FIXED'].map((g) => [g, []]));
  let group = null;
  for (const line of log.split('\n')) {
    const head = line.match(/^`(NEW|IMPROVED|FIXED)`$/);
    if (head) group = groups.get(head[1]);
    const [, its, text] = line.match(/^- `(\d+\.\d+)` (.*)$/) ?? [];
    if (!its || !group || (after ? !newer(its, after) || newer(its, short) : its !== short)) continue;
    if (windows && text.startsWith('`Android` ')) continue;
    group.push(`- ${windows ? text.replace(/^`Desktop` /, '') : text}`);
  }
  return [...groups].filter(([, lines]) => lines.length).map(([name, lines]) => `\`${name}\`\n${lines.join('\n')}`).join('\n\n');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = process.argv.indexOf('--since');
  console.log(notes(process.argv[2], { since: at > 0 ? process.argv[at + 1] : undefined, windows: process.argv.includes('--windows') }));
}
