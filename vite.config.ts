// (Node's fs, without the types of all of Node for the one function.)
// @ts-expect-error: no @types/node in this project
import { readFileSync as readFile } from 'node:fs';
const readFileSync = readFile as (path: string) => Uint8Array;
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };

/** Writes dist/version.json: "here is a Bento", for an app that was given this address (desktop: server.rs),
 *  and its version. The running app polls it to show the Update box (UpdateBox in src/components/Panels.tsx). */
function versionFile(): Plugin {
  return {
    name: 'bento-version-file',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ app: 'bento', version: pkg.version }) });
    },
  };
}

/** The engine that reads the words of a Teams screenshot (src/plugins/calendar/teamsImport.ts), as files of
 *  Bento under /ocr/: its worker, its program (with SIMD) and its English. Nothing is fetched
 *  from another site, and they load only when a screenshot is read. */
function ocrFiles(): Plugin {
  const files: [string, string][] = [
    ['ocr/worker.min.js', 'node_modules/tesseract.js/dist/worker.min.js'],
    ['ocr/tesseract-core-simd-lstm.wasm.js', 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js'],
    ['ocr/eng.traineddata.gz', 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ];
  return {
    name: 'bento-ocr-files',
    apply: 'build',
    generateBundle() {
      for (const [fileName, from] of files) this.emitFile({ type: 'asset', fileName, source: readFileSync(from) });
    },
  };
}

/** /sw.js (src/sw/sw.js) with the files of this build, so Bento opens without a connection. */
function serviceWorker(): Plugin {
  return {
    name: 'bento-service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => f.startsWith('assets/')).sort();
      const page = bundle['index.html'];
      const text = files.join('\n') + (page?.type === 'asset' ? String(page.source) : '');
      // (Any short mark that changes with the build.)
      let h = 5381;
      for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
      const source = new TextDecoder()
        .decode(readFileSync('src/sw/sw.js'))
        .replace('__FILES__', JSON.stringify([...files.map((f) => `/${f}`), '/favicon.svg']))
        .replace('__BUILD__', h.toString(36));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  plugins: [react(), versionFile(), ocrFiles(), serviceWorker()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { outDir: 'dist', emptyOutDir: true },
});
