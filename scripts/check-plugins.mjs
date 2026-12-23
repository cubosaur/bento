// Holds the build to the two rules of the plugins (src/lib/plugins.tsx):
//   1. A plugin (src/plugins/<id>/) imports nothing from another plugin.
//   2. What all share (the rest of src/) imports no plugin. Only src/plugins/index.ts, the list of
//      the plugins, does.
// They meet in a place (Slots) or an offer (Services) instead. `npm run build` runs this first.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const plugins = join(src, 'plugins');

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

/** The plugin a file belongs to (its folder under src/plugins), or null: shared. */
function pluginOf(path) {
  const rel = relative(plugins, path);
  if (rel.startsWith('..')) return null;
  const parts = rel.split(sep);
  return parts.length > 1 ? parts[0] : null;
}

const wrong = [];
for (const file of files(src)) {
  const mine = pluginOf(file);
  // The list of the plugins is the one place that names them all.
  if (file === join(plugins, 'index.ts')) continue;
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/(?:from\s+|import\s+|import\()(['"])(\.{1,2}\/[^'"]+)\1/g)) {
    const theirs = pluginOf(resolve(dirname(file), m[2]));
    if (!theirs || theirs === mine) continue;
    wrong.push(`${relative(src, file).replaceAll(sep, '/')}: imports ${m[2]} (${mine ? `plugin "${mine}" from plugin "${theirs}"` : `shared code from plugin "${theirs}"`})`);
  }
}

if (wrong.length) {
  console.error(`Plugins must not import each other, and shared code must not import a plugin (${wrong.length}):\n  ${wrong.join('\n  ')}`);
  process.exit(1);
}
console.log('plugins: no plugin imports another one.');
