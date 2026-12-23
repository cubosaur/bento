// The part of the web that the server code (worker/) uses, for the engine in this app (engine.rs):
// Request, Response, Headers, URL, fetch, crypto, and the storage of worker/db.ts. `app` is what
// the app gives. Everything answers at once: the engine has a thread of its own for each question.
(() => {
  const app = globalThis.app;
  delete globalThis.app;
  const buf = (x) => (x instanceof ArrayBuffer ? x : x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength));

  class TextEncoder {
    encode(s = '') {
      return new Uint8Array(app.bytes(String(s)));
    }
  }
  class TextDecoder {
    decode(x) {
      return x === undefined ? '' : app.utf8(buf(x));
    }
  }
  const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  globalThis.btoa = (s) => {
    let out = '';
    for (let i = 0; i < s.length; i += 3) {
      const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2);
      if (a > 255 || b > 255 || c > 255) throw new Error('btoa: a letter outside of one byte');
      const n = (a << 16) | ((b || 0) << 8) | (c || 0);
      out += DIGITS[n >> 18] + DIGITS[(n >> 12) & 63] + (i + 1 < s.length ? DIGITS[(n >> 6) & 63] : '=') + (i + 2 < s.length ? DIGITS[n & 63] : '=');
    }
    return out;
  };
  globalThis.atob = (s) => {
    s = String(s).replace(/[\t\n\f\r ]/g, '').replace(/={1,2}$/, '');
    if (s.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(s)) throw new Error('atob: not base64');
    let out = '', bits = 0, n = 0;
    for (const ch of s) {
      n = ((n << 6) | DIGITS.indexOf(ch)) & 0xffffff;
      bits += 6;
      if (bits >= 8) out += String.fromCharCode((n >> (bits -= 8)) & 255);
    }
    return out;
  };

  class Headers {
    #all = new Map();
    constructor(init) {
      if (!init) return;
      const list = init instanceof Headers || Array.isArray(init) ? [...init] : Object.entries(init);
      for (const [k, v] of list) this.append(k, v);
    }
    get(k) {
      return this.#all.get(k.toLowerCase()) ?? null;
    }
    has(k) {
      return this.#all.has(k.toLowerCase());
    }
    set(k, v) {
      this.#all.set(k.toLowerCase(), String(v));
    }
    append(k, v) {
      const was = this.get(k);
      this.set(k, was === null ? v : `${was}, ${v}`);
    }
    delete(k) {
      this.#all.delete(k.toLowerCase());
    }
    [Symbol.iterator]() {
      return this.#all.entries();
    }
  }

  /** What Request and Response share. A body is text, bytes, or a file of the storage. */
  class Body {
    constructor(body, headers) {
      this.body = body ?? null;
      this.headers = new Headers(headers);
    }
    async text() {
      const b = this.body;
      return b === null ? '' : typeof b === 'string' ? b : app.utf8(buf(b));
    }
    async json() {
      return JSON.parse(await this.text());
    }
    async arrayBuffer() {
      const b = this.body;
      return b === null ? new ArrayBuffer(0) : typeof b === 'string' ? app.bytes(b) : buf(b);
    }
  }
  class Request extends Body {
    constructor(url, { method = 'GET', headers, body } = {}) {
      super(body, headers);
      this.url = url;
      this.method = method;
    }
  }
  class Response extends Body {
    constructor(body, { status = 200, headers } = {}) {
      super(body, headers);
      this.status = status;
      this.ok = status >= 200 && status < 300;
    }
  }

  class URLSearchParams {
    #list;
    constructor(text = '') {
      const plain = (s) => {
        try {
          return decodeURIComponent(s.replace(/\+/g, ' '));
        } catch {
          return s;
        }
      };
      this.#list = text.replace(/^\?/, '').split('&').filter(Boolean).map((p) => {
        const at = p.indexOf('=');
        return at < 0 ? [plain(p), ''] : [plain(p.slice(0, at)), plain(p.slice(at + 1))];
      });
    }
    get(k) {
      return this.#list.find(([n]) => n === k)?.[1] ?? null;
    }
    has(k) {
      return this.#list.some(([n]) => n === k);
    }
  }
  class URL {
    constructor(text) {
      Object.assign(this, JSON.parse(app.url(String(text))));
      this.searchParams = new URLSearchParams(this.search);
    }
    toString() {
      return this.href;
    }
  }

  globalThis.fetch = async (url, { method = 'GET', headers, body, signal } = {}) => {
    const r = app.fetch(String(url), method, JSON.stringify([...new Headers(headers)]), body ?? '', signal?.ms ?? 30000);
    return new Response(r.body, { status: r.status, headers: JSON.parse(r.headers) });
  };

  const rawOf = (jwk) => {
    const half = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(`\x04${half(jwk.x)}${half(jwk.y)}`, (c) => c.charCodeAt(0)).buffer;
  };
  const url64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unurl = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)).buffer;
  const derive = (alg, key, bits) => {
    if (alg.name === 'PBKDF2') return app.pbkdf2(key.raw, buf(alg.salt), alg.iterations, bits / 8);
    if (alg.name === 'HKDF') return app.hkdf(key.raw, buf(alg.salt), buf(alg.info), bits / 8);
    if (alg.name === 'ECDH') return app.shared(unurl(key.jwk.d), alg.public.raw ?? rawOf(alg.public.jwk));
    throw new Error(`crypto: ${alg.name} is not here`);
  };
  globalThis.crypto = {
    randomUUID: () => app.uuid(),
    getRandomValues(view) {
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength).set(new Uint8Array(app.random(view.byteLength)));
      return view;
    },
    subtle: {
      digest: async (_name, data) => app.sha256(buf(data)),
      importKey: async (form, data) => (form === 'jwk' ? { jwk: data } : { raw: buf(data) }),
      exportKey: async (form, key) => (form === 'jwk' ? key.jwk : (key.raw ?? rawOf(key.jwk))),
      generateKey: async () => {
        const [d, p] = app.pair();
        const at = new Uint8Array(p);
        const open = { kty: 'EC', crv: 'P-256', x: url64(at.slice(1, 33)), y: url64(at.slice(33)) };
        return { privateKey: { jwk: { ...open, d: url64(new Uint8Array(d)) } }, publicKey: { jwk: open } };
      },
      deriveBits: async (alg, key, bits) => derive(alg, key, bits),
      deriveKey: async (alg, key, to) => ({ raw: derive(alg, key, to.length) }),
      encrypt: async (alg, key, data) => app.aes(false, key.raw, buf(alg.iv), buf(data)),
      decrypt: async (alg, key, data) => app.aes(true, key.raw, buf(alg.iv), buf(data)),
    },
  };
  const line = (...x) => app.log(x.map((v) => (v instanceof Error ? `${v.message}\n${v.stack}` : typeof v === 'string' ? v : JSON.stringify(v))).join(' '));
  globalThis.console = { log: line, info: line, warn: line, error: line, debug: () => {} };
  globalThis.AbortSignal = { timeout: (ms) => ({ ms }) };
  Object.assign(globalThis, { TextEncoder, TextDecoder, Headers, Request, Response, URL, URLSearchParams });

  // ---------- the storage (worker/db.ts) ----------

  class Statement {
    constructor(sql, values = []) {
      this.sql = sql;
      this.values = values;
    }
    bind(...values) {
      if (values.includes(undefined)) throw new Error(`a value is undefined: ${this.sql}`);
      return new Statement(this.sql, values);
    }
    async all() {
      const [rows, changes] = app.query(this.sql, JSON.stringify(this.values));
      return { success: true, results: JSON.parse(rows), meta: { changes } };
    }
    run() {
      return this.all();
    }
    async first() {
      return (await this.all()).results[0] ?? null;
    }
  }
  const DB = {
    prepare: (sql) => new Statement(sql),
    batch: async (list) => JSON.parse(app.batch(JSON.stringify(list.map((s) => [s.sql, s.values])))).map((results) => ({ success: true, results })),
  };
  const MEDIA = {
    put: async (key, value, opts) => app.putFile(key, typeof value === 'string' ? app.bytes(value) : buf(value), opts?.httpMetadata?.contentType ?? ''),
    get: async (key) => {
      const contentType = app.findFile(key);
      return contentType === undefined ? null : { body: { file: key }, size: 0, httpMetadata: { contentType } };
    },
    list: async ({ prefix = '' } = {}) => ({ objects: app.files().filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
    delete: async () => {},
  };
  const env = (ask) => ({
    DB,
    MEDIA,
    BACKUPS: MEDIA,
    // A function: no setting of a server at Cloudflare can be one, so nobody opens a server by it.
    LOCAL: () => ({ device: !!ask?.device, proven: app.proven() }),
    // The copy of the night is the file of the data itself (store.rs).
    COPY: () => app.nightly(),
  });

  const code = globalThis.server.default ?? globalThis.server;
  globalThis.server = undefined;
  /** One question; the answer goes to `app.answer`. */
  globalThis.ask = (ask, body) => {
    const request = new Request(ask.url, { method: ask.method, headers: ask.headers, body });
    const say = (r) => app.answer(r.status, JSON.stringify([...r.headers]), r.body?.file ? '' : (r.body ?? ''), r.body?.file ?? '');
    code.fetch(request, env(ask)).then(say, (err) => {
      console.error(err);
      say(new Response('{"error":"the server failed"}', { status: 500, headers: { 'Content-Type': 'application/json' } }));
    });
  };
  globalThis.clock = (cron) => {
    const all = [];
    code.scheduled({ cron }, env(), { waitUntil: (p) => all.push(p) }).then(() => Promise.all(all)).then(
      () => app.answer(200, '[]', '', ''),
      (err) => app.answer(500, '[]', String(err?.message ?? err), ''),
    );
  };
})();
