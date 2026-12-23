// Runs wrangler with the settings of the server: private/wrangler.jsonc when it is there (the
// address, the database and the sign-in of a live Bento; never public), else wrangler.jsonc, which
// knows no server and is enough for this PC.
//
//   node scripts/cloud.mjs dev | deploy | d1 migrations apply bento --local | …
//
// What Bento keeps on this PC while it is tried stays in .wrangler/state of the main folder,
// whichever file is used.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const own = 'private/wrangler.jsonc';
const config = existsSync(path.join(root, own)) ? own : 'wrangler.jsonc';
if (config !== own && (args[0] === 'deploy' || args.includes('--remote'))) {
  console.error(`STOP: no server to send this to. Its values go into ${own}, a copy of wrangler.jsonc.`);
  process.exit(1);
}
const local = args[0] === 'dev' || args.includes('--local');
const keep = local && !args.includes('--persist-to') ? ['--persist-to', '.wrangler/state'] : [];
const run = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args, '--config', config, ...keep], { cwd: root, stdio: 'inherit' });
process.exit(run.status ?? 1);
