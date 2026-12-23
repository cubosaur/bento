// What the Windows app carries (npm run build runs this at its end; the app takes it in when it is
// built), in desktop/build/, which is not in git:
//   web/        its own pages (desktop/offline: the start, the card of a dragged tab)
//   web/app/    the page of Bento (dist/), for "On this PC"
//   server.js   the code of the server (worker/) as one file, for the engine in the app
//               (desktop/src-tauri/src/local/engine.rs)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const to = path.join(root, 'desktop', 'build');
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(path.join(root, 'desktop', 'offline'), path.join(to, 'web'), { recursive: true });
fs.cpSync(path.join(root, 'dist'), path.join(to, 'web', 'app'), { recursive: true });
await build({
  configFile: false,
  root,
  logLevel: 'warn',
  publicDir: false,
  build: { outDir: to, emptyOutDir: false, target: 'es2023', minify: true, lib: { entry: path.join(root, 'worker', 'index.ts'), formats: ['iife'], name: 'server', fileName: () => 'server.js' } },
});
