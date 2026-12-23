import { ApiError } from './api';
import { hosting } from './hosting';

/* The data of the person goes from one server of theirs to another (worker/move.ts): from this PC
 * to a server, or from a server to this PC. This page is the one of the server that is not this PC,
 * and stands between the two: it asks one with its sign-in, and the other through the Windows app.
 * It cannot read what it carries: each part is sealed for the server it goes to. */

export type Lock = 'journal' | 'cycle' | 'canvas';
export const LOCK_NAMES: Record<Lock, string> = { journal: 'the journal', cycle: 'Health', canvas: 'the locked canvases' };
const HEADERS: Record<Lock, string> = { journal: 'X-Journal-Key', cycle: 'X-Cycle-Key', canvas: 'X-Canvas-Key' };

interface Answer {
  status: number;
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}
type Side = (method: string, path: string, headers?: Record<string, string>, body?: Uint8Array<ArrayBuffer> | string) => Promise<Answer>;

const server: Side = async (method, path, headers = {}, body) => {
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body, credentials: 'same-origin', redirect: 'manual' });
  } catch {
    throw new ApiError(0, 'The server cannot be reached.');
  }
  if (res.type === 'opaqueredirect') throw new ApiError(0, 'Your sign-in has ended. Start Bento again and sign in.');
  return { status: res.status, type: res.headers.get('Content-Type') ?? '', bytes: new Uint8Array(await res.arrayBuffer()) };
};

const toBase64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
const pc: Side = async (method, path, headers = {}, body = '') => {
  const r = await hosting!.ask(method, path, Object.entries(headers), toBase64(typeof body === 'string' ? new TextEncoder().encode(body) : body));
  return { status: r.status, type: r.type, bytes: Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0)) };
};

const jsonOf = <T>(a: Answer): T => JSON.parse(new TextDecoder().decode(a.bytes)) as T;
async function said<T>(side: Side, method: string, path: string, headers?: Record<string, string>, body?: object): Promise<T> {
  const a = await side(method, path, { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body && JSON.stringify(body));
  const answer = a.type.includes('json') ? jsonOf<T & { error?: string }>(a) : null;
  if (a.status !== 200 || !answer) throw new ApiError(a.status, a.status === 404 ? 'Your server needs Bento 2.0 first.' : (answer?.error ?? `The server answered ${a.status}.`), answer);
  return answer;
}

/** A PIN is needed first: of these. */
export class Locked extends Error {
  constructor(public locks: Lock[]) {
    super('a PIN is needed');
  }
}

export function startMove(way: 'in' | 'out') {
  const [from, to] = way === 'in' ? [server, pc] : [pc, server];
  const keys: Record<string, string> = {};
  let stopped = false;
  return {
    stop: () => void (stopped = true),
    /** The PIN of one of the locks, asked of the old place. */
    async unlock(lock: Lock, pin: string): Promise<{ ok: true } | { ok: false; left: number; wait: number; text?: string }> {
      try {
        const out = await said<{ key: string }>(from, 'POST', `/api/${lock}/unlock`, {}, { pin });
        keys[HEADERS[lock]] = out.key;
        return { ok: true };
      } catch (err) {
        const e = err as ApiError;
        const b = (e.body ?? {}) as { left?: number; wait?: number };
        return e.status === 401 || e.status === 429 ? { ok: false, left: Number(b.left) || 0, wait: Number(b.wait) || 0 } : { ok: false, left: -1, wait: 0, text: e.message };
      }
    },
    /** All of it. `step`: how much is done, 0 to 1. It can run again after an error: what is there
     *  already stays. */
    async run(step: (done: number) => void): Promise<void> {
      let here: { tables: Record<string, number>; pictures: string[] };
      try {
        here = await said(from, 'GET', '/api/move', keys);
      } catch (err) {
        if (err instanceof ApiError && err.status === 423) throw new Locked((err.body as { locked: Lock[] }).locked);
        throw err;
      }
      const boot = await said<{ seal?: { pub: string } }>(to, 'GET', '/api/boot');
      if (!boot.seal) throw new ApiError(404, 'Your server needs Bento 2.0 first.');
      const pub = encodeURIComponent(boot.seal.pub);
      const tables = Object.entries(here.tables).filter(([, n]) => n);
      // (A picture is worth some rows: it takes longer.)
      const all = tables.reduce((n, [, m]) => n + m, 0) + here.pictures.length * 20 || 1;
      let done = 0;
      const { empty } = await said<{ empty: boolean }>(to, 'POST', '/api/move/start', {}, {});
      for (const [table, n] of tables) {
        let next: number | null = 0;
        while (next !== null) {
          if (stopped) throw new Error('stopped');
          const part: { box: object; next: number | null } = await said(from, 'GET', `/api/move/rows?table=${table}&from=${next}&to=${pub}`, keys);
          await said(to, 'POST', '/api/move/rows', {}, { table, box: part.box, empty });
          step((done + Math.min(n, part.next ?? n)) / all);
          next = part.next;
        }
        done += n;
      }
      const left = [...here.pictures];
      const one = async () => {
        for (let id = left.pop(); id; id = left.pop()) {
          if (stopped) throw new Error('stopped');
          const p = await from('GET', `/api/media/${id}`);
          if (p.status === 200) {
            const put = await to('PUT', `/api/media/${id}`, { 'Content-Type': p.type }, p.bytes);
            if (put.status !== 200) throw new ApiError(put.status, 'A picture could not be brought over.');
          }
          step((done += 20) / all);
        }
      };
      await Promise.all([one(), one(), one()]);
      // The doors that were opened for this close again.
      for (const [name, key] of Object.entries(keys)) {
        const lock = (Object.keys(HEADERS) as Lock[]).find((l) => HEADERS[l] === name)!;
        await from('POST', `/api/${lock}/lock`, { [name]: key, 'Content-Type': 'application/json' }, '{}').catch(() => undefined);
      }
      step(1);
    },
  };
}
