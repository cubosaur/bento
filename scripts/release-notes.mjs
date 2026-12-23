// The text of a version from CHANGELOG.md, for GitHub and for the update of the Windows app.
//
//   node scripts/release-notes.mjs 2.3.0            everything
//   node scripts/release-notes.mjs 2.3.0 --windows  without what is only for Android
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function notes(version, { windows = false } = {}) {
  const log = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  // (Each entry starts with its version, and a group of them with its name: `NEW`.)
  const tag = `- \`${version.split('.').slice(0, 2).join('.')}\` `;
  const out = [];
  let group = null;
  for (const line of log.split('\n')) {
    if (/^`(NEW|IMPROVED|FIXED)`$/.test(line)) group = line;
    else if (line.startsWith(tag)) {
      const text = line.slice(tag.length);
      if (windows && text.startsWith('`Android` ')) continue;
      if (group) out.push(`${out.length ? '\n' : ''}${group}`);
      group = null;
      out.push(`- ${windows ? text.replace(/^`Desktop` /, '') : text}`);
    }
  }
  return out.join('\n').trim();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(notes(process.argv[2], { windows: process.argv.includes('--windows') }));
