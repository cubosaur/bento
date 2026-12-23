// Takes the pictures of the documentation (docs/pictures): Bento with the made-up person of
// scripts/demo-data.mjs, on the PC and on a phone, in the dark and in the light look.
//
//   npm run pictures                 all of them
//   npm run pictures -- calendar     only those with this in their name
//
// It is always the same Wednesday there, so a picture changes only when Bento does, and only what
// changed is written. .github/workflows/pictures.yml runs it every week. It needs Edge or Chrome
// (BROWSER=<path> for another place).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const DAY = '2026-10-14';
const PORT = 8794;
const OUT = 'docs/pictures';
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const wanted = (name) => !only.length || only.some((o) => name.includes(o));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const BROWSER = [process.env.BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((f) => f && existsSync(f));
if (!BROWSER) throw new Error('no Edge and no Chrome here: BROWSER=<path>');

// ---------- what is taken ----------

/** The tabs of the sidebar, each with what is done on its page before the picture, and at which sizes
 *  (all, unless it says). */
const PAGES = [
  ['notes', 'Notes'],
  ['calendar', 'Calendar'],
  ['meetings', 'Meeting notes'],
  ['achievements', 'Achievements'],
  ['tags', 'Tags'],
  ['journal', 'Journal'],
  ['health', 'Health'],
  ['consistency', 'Consistency'],
  ['fitness', 'Fitness'],
  ['canvases', 'Canvas'],
  ['canvas', 'Canvas', async (p) => (await p.click(`document.querySelector('.cv-card')`), await wait(1500))],
  ['hosting', 'Settings', async (p) => (await p.click(`[...document.querySelectorAll('.set-nav button')].find((b) => /^Hosting/.test(b.textContent))`), await wait(600)), ['pc']],
  ['plugins', 'Settings', async (p) => (await p.click(`[...document.querySelectorAll('.setv button')].find((b) => /^Plugins/.test(b.textContent) || b.getAttribute('aria-label') === 'Plugins')`), await wait(600))],
];

/** The moving ones: what happens in them. */
const FILMS = [
  [
    'tasks',
    'small',
    async (p) => {
      const item = (text) => `[...document.querySelectorAll('.item')].find((i) => i.textContent.includes('${text}'))`;
      await p.click(`[...document.querySelectorAll('.drow.today .add-box')].at(-1)`);
      for (const text of ['Plan the weekend', 'Book the train', 'Find the tent']) {
        await p.type(text);
        await wait(250);
        await p.key('Enter');
      }
      await p.key('Escape');
      await wait(300);
      // (Under the first one.)
      for (const text of ['Book the train', 'Find the tent']) {
        await p.click(`${item(text)}.querySelector('.item-text')`);
        await wait(250);
        await p.key('Tab');
        await p.key('Escape');
        await wait(350);
      }
      await wait(300);
      for (const text of ['Book the train', 'Find the tent']) {
        await p.click(`${item(text)}.querySelector('.tick')`);
        await wait(600);
      }
      await wait(1500);
    },
  ],
  [
    'tabs',
    'pc',
    async (p) => {
      const open = async (name) => {
        await p.click(`document.querySelector('.tab-plus')`);
        await wait(1100);
        await p.click(`document.querySelector('.newtab-tile[aria-label="${name}"]')`);
        await wait(1100);
      };
      await open('Calendar');
      await open('Consistency');
      await p.click(`document.querySelectorAll('.tab')[0]`);
      await wait(900);
      await p.click(`document.querySelectorAll('.tab')[1]`);
      await wait(1200);
    },
  ],
  [
    'phone',
    'phone',
    async (p) => {
      for (const name of ['Calendar', 'Consistency', 'Notes']) {
        await p.click(`document.querySelector('[aria-label="Menu"]')`);
        await wait(700);
        await p.click(`[...document.querySelectorAll('.sidebar button')].find((b) => b.textContent.trim() === ${JSON.stringify(name)})`);
        await wait(1100);
      }
    },
  ],
];

/** What the Windows app says of a made-up PC (src/lib/hosting.ts), with the code of its address: a
 *  number for each row of it, a bit for each square. */
const CODE = '8u9klb 4jjdxd 6h46l9 6h1ljx 6gi63h 4iq4ht 8tz2pr p1xc 1kixqq 8unmz9 4mqci7 79um94 560mba 84e0pi 4tmszw 55npjm 6tuces 4xfonz 4v09nc uzmas 5j9e1j 5v04qo 4tgiv3 5as9q9 jqe71 3h0k0t 7a5ie5 6tnm81 354f3z'.split(' ').map((r) => parseInt(r, 36));
const HOSTING = {
  here: true,
  server: null,
  folder: 'Documents\\Bento',
  size: 2_400_000,
  data: true,
  carry: null,
  share: {
    on: true,
    state: 'on',
    more: null,
    address: 'https://desk.example.ts.net',
    qr: { size: CODE.length, path: CODE.flatMap((row, y) => CODE.map((_, x) => ((row >> x) & 1 ? `M${x} ${y}h1v1h-1z` : ''))).join('') },
    devices: [{ id: 'a', name: 'Phone', kind: 'phone', seen: 0 }, { id: 'b', name: 'Laptop', kind: 'desktop', seen: 50 }],
  },
};

const SIZES = { pc: { width: 1280, height: 800, scale: 1.5, round: 12 }, phone: { width: 375, height: 780, scale: 2, round: 28 }, small: { width: 940, height: 600, scale: 1.5, round: 12 } };

// ---------- the browser ----------

/** What runs before the page: the day it is there, and on the PC the frame of the Windows app. */
const before = (size) => `(() => {
  const Real = Date, off = Real.parse('${DAY}T10:40:00Z') - Real.now();
  window.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(Real.now() + off); } static now() { return Real.now() + off; } };
  ${size !== 'phone' ? `const none = async () => null;
  window.hqDesktop = new Proxy({ version: '9.0.0', label: 'main', isMaximized: async () => false, notifyState: async () => 'on', isShown: async () => true, hosting: { info: async () => { const now = Date.now(), said = ${JSON.stringify(HOSTING)}; said.copy = now - 7.6 * 36e5; for (const d of said.share.devices) d.seen = now - d.seen * 36e5 / 2; return said; } } }, { get: (t, k) => (k in t ? t[k] : k === 'prefs' ? undefined : none) });` : ''}
})()`;

/** The arrow that shows where a film clicks. */
const POINTER = `(() => { const e = document.createElement('div'); e.id = 'film-pointer'; e.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;pointer-events:none;transition:transform .32s cubic-bezier(.3,.7,.3,1);transform:translate(640px,420px)'; e.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 2.5v17l4.6-4.3 3 6.6 3-1.4-3-6.4h6.3z" fill="#fff" stroke="#111" stroke-width="1.4"/></svg>'; document.documentElement.append(e); })()`;
const FINGER = POINTER.replace(/e\.innerHTML = '.*?';/, `e.innerHTML = '<div style="width:34px;height:34px;margin:-17px;border-radius:50%;background:#8bb4ff66;border:1.5px solid #8bb4ff"></div>';`).replace('640px,420px', '190px,600px');

async function browser(size, look) {
  const dir = mkdtempSync(path.join(tmpdir(), 'bento-pictures-'));
  const { width, height, scale } = SIZES[size];
  const proc = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-color-profile=srgb', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await wait(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  let n = 0;
  let heard = () => undefined;
  const open = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Runtime.exceptionThrown') console.error(`${size} ${look}: ${d.params.exceptionDetails.exception?.description}`);
    if (d.method === 'Page.screencastFrame') heard(d.params);
    open.get(d.id)?.(d);
    open.delete(d.id);
  };
  const send = (method, params = {}) =>
    new Promise((ok, no) => {
      open.set(++n, (d) => (d.error ? no(new Error(`${method}: ${d.error.message}`)) : ok(d.result)));
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const ev = async (text) => {
    const r = await send('Runtime.evaluate', { expression: text, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`${text.slice(0, 120)}: ${r.exceptionDetails.exception?.description}`);
    return r.result.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: size === 'phone' });
  if (size === 'phone') await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: before(size) });
  const media = (calm) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: look }, { name: 'prefers-reduced-motion', value: calm ? 'reduce' : 'no-preference' }] });
  const page = {
    size,
    look,
    /** Bento from the start, without anything the last picture left. */
    async start({ calm = true } = {}) {
      await media(calm);
      await send('Storage.clearDataForOrigin', { origin: `http://localhost:${PORT}`, storageTypes: 'all' });
      await send('Page.navigate', { url: `http://localhost:${PORT}/` });
      for (let i = 0; i < 100; i++) {
        await wait(150);
        if (await ev(`document.readyState === 'complete' && !document.querySelector('#splash') && !!document.querySelector('.item')`).catch(() => false)) break;
        if (i === 99) throw new Error(`${size} ${look}: Bento did not open`);
      }
      await wait(1200);
    },
    ev,
    async click(what) {
      const at = await ev(`(() => { const e = ${what}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 60), r.top + r.height / 2]; })()`);
      if (!at) throw new Error(`${size} ${look}: not there: ${what}`);
      if (await ev(`(() => { const p = document.querySelector('#film-pointer'); if (p) p.style.transform = 'translate(${at[0]}px, ${at[1]}px)'; return !!p; })()`)) await wait(420);
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    },
    /** Off everything, so nothing in the picture is lit by the pointer. */
    away: () => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: height - 1 }),
    async type(text) {
      for (const c of text) {
        await send('Input.insertText', { text: c });
        await wait(35);
      }
    },
    async key(key) {
      const code = { Enter: 13, Escape: 27, Tab: 9 }[key];
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
      await wait(200);
    },
    async go(name) {
      await page.click(`document.querySelector('[aria-label="Menu"]')`);
      await wait(300);
      await page.click(`[...document.querySelectorAll('.sidebar button')].find((b) => b.textContent.trim() === ${JSON.stringify(name)})`);
      await wait(1500);
    },
    shot: async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
    /** Every picture the browser draws, with its time (ms), until the function it gives is called. */
    async record() {
      const frames = [];
      heard = (f) => {
        const at = f.metadata.timestamp * 1000;
        // (12 in a second are enough.)
        if (frames.length > 1 && at - frames.at(-2)[0] < 83) frames.pop();
        frames.push([at, Buffer.from(f.data, 'base64')]);
        void send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
      };
      await send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: width * scale, maxHeight: height * scale });
      return async () => {
        await wait(300);
        await send('Page.stopScreencast');
        return frames;
      };
    },
    async close() {
      // (The browser may be gone before it answers.)
      await Promise.race([send('Browser.close').catch(() => undefined), wait(2000)]);
      ws.close();
      // (It takes a moment until the browser lets go of its files. What stays is in the temporary folder.)
      await Promise.race([new Promise((r) => (proc.exitCode === null ? proc.once('exit', r) : r())), wait(3000)]);
      proc.kill();
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        /* a later run of the computer cleans it */
      }
    },
  };
  return page;
}

// ---------- the files ----------

/** The corners of the window, and a thin line around it (it has to stand on a white and on a dark page). */
function framed(size, width) {
  const s = SIZES[size];
  const [w, h] = [width, Math.round((width * s.height) / s.width)];
  const r = (s.round * width) / s.width;
  const svg = (inside) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inside}</svg>`);
  return { w, h, mask: svg(`<rect width="${w}" height="${h}" rx="${r}"/>`), line: svg(`<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${r - 1}" fill="none" stroke="#808080" stroke-opacity=".45" stroke-width="2"/>`) };
}
const frame = (png, f) => sharp(png).resize(f.w, f.h).composite([{ input: f.line }, { input: f.mask, blend: 'dest-in' }]).png().toBuffer();

const changed = [];
/** Only when it does not look as the one that is there (a soft edge may differ by a hair). */
async function keep(file, webp) {
  if (existsSync(file)) {
    const [a, b] = await Promise.all([readFileSync(file), webp].map((x) => sharp(x, { animated: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
    if (a.info.width === b.info.width && a.info.height === b.info.height) {
      let far = 0;
      for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i] - b.data[i]) > 40) far++;
      if (far < a.data.length / 20000) return;
    }
  }
  writeFileSync(file, webp);
  changed.push(path.basename(file));
}

async function still(p, name) {
  await p.away();
  await wait(250);
  const f = framed(p.size, p.size === 'pc' ? 1600 : 640);
  await keep(`${OUT}/${name}-${p.size}-${p.look}.webp`, await sharp(await frame(await p.shot(), f)).webp({ quality: 88, effort: 5 }).toBuffer());
}

async function film(p, name, act) {
  await p.start({ calm: false });
  await p.ev(p.size === 'phone' ? FINGER : POINTER);
  const film = await p.record();
  let frames;
  try {
    await wait(500);
    await act(p);
  } finally {
    frames = await film();
    // (The next one finds Bento as this one did.)
    await p.ev(`fetch('/api/weeks').then((r) => r.json()).then((w) => Promise.all(w.items.filter((i) => /^(Plan the weekend|Book the train|Find the tent)$/.test(i.text)).map((i) => fetch('/api/items/' + i.id, { method: 'DELETE' })))).then(() => 1)`);
  }
  const f = framed(p.size, p.size === 'phone' ? 420 : 1000);
  // (What did not move stays one picture, that stands longer.)
  const parts = [];
  for (let i = 0; i < frames.length; i++) {
    const ms = Math.round((frames[i + 1]?.[0] ?? frames[i][0] + 1200) - frames[i][0]);
    const last = parts.at(-1);
    if (last && last.raw.equals(frames[i][1])) last.ms += ms;
    else parts.push({ raw: frames[i][1], ms });
  }
  const pictures = await Promise.all(parts.map((x) => frame(x.raw, f)));
  // (A film is never the same twice: it is made anew only when it is not there, or was asked for.)
  const file = `${OUT}/${name}-${p.look}.webp`;
  writeFileSync(file, await sharp(pictures, { join: { animated: true } }).webp({ quality: 74, effort: 4, loop: 0, delay: parts.map((x) => Math.max(20, x.ms)) }).toBuffer());
  changed.push(path.basename(file));
}

// ---------- all of it ----------

mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, ['scripts/demo.mjs', '--day', DAY, '--state', '.wrangler/pictures', '--port', String(PORT)], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, TZ: 'UTC' } });
const stopServer = () => (process.platform === 'win32' ? spawnSync('taskkill', ['/T', '/F', '/PID', String(server.pid)], { stdio: 'ignore' }) : server.kill());
let failed = 0;
try {
  for (let i = 0; ; i++) {
    if (await fetch(`http://localhost:${PORT}/version.json`).then((r) => r.ok, () => false)) break;
    if (i > 300) throw new Error('the demo did not start');
    await wait(300);
  }
  const looks = ['dark', 'light'];
  const run = async (size, look) => {
    const p = await browser(size, look);
    try {
      const pages = PAGES.filter(([name]) => wanted(name));
      for (const [name, tab, then, sizes] of pages) {
        if (sizes && !sizes.includes(size)) continue;
        await p.start();
        if (tab !== 'Notes') await p.go(tab);
        await then?.(p);
        await still(p, name);
      }
    } catch (e) {
      failed++;
      console.error(e.message);
    } finally {
      await p.close();
    }
  };
  await Promise.all(['pc', 'phone'].flatMap((size) => looks.map((look) => run(size, look))));
  // The films one after the other, since they change what is in Bento and want a calm computer.
  for (const [name, size, act] of FILMS) {
    for (const look of looks) {
      if (only.length ? !wanted(name) : existsSync(`${OUT}/${name}-${look}.webp`)) continue;
      const p = await browser(size, look);
      try {
        await film(p, name, act);
      } catch (e) {
        failed++;
        console.error(e.message);
      } finally {
        await p.close();
      }
    }
  }
} finally {
  stopServer();
}
console.log(changed.length ? `New or changed: ${changed.join(', ')}` : 'Every picture is as it was.');
process.exit(failed ? 1 : 0);
