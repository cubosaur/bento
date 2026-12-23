import { api, ApiError, newId } from '../../lib/api';
import { queue } from '../../lib/outbox';
import { busy, holdSave } from '../../lib/saver';
import { addElements, imageElement, topKeys } from './actions';
import type { Session } from './doc';
import type { Point } from './geometry';
import type { Prepared, PrepareRequest, PrepareResult } from './imageWorker';
import { localPreviews, previewOn } from './media';
import { markFresh } from './motion';
import { addLate } from './store';
import { Signal } from './util';

/* New pictures: dropped, pasted or picked. Each is made ready in a worker, stored
 * (three sizes: media.ts), and only then put on the canvas, so a canvas never points to a picture
 * that is not there. Until then a "ghost" shows where it goes. */

export interface Ghost {
  key: number;
  x: number;
  y: number;
  w: number;
  h: number;
  progress: number;
  url?: string;
}

export interface Stored {
  asset: string;
  w: number;
  h: number;
}

const GAP = 24;
const ROW_MAX = 5;

const IMAGE_NAMES = /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i;
export const imageFiles = (files: Iterable<File>): File[] => [...files].filter((f) => f.type.startsWith('image/') || IMAGE_NAMES.test(f.name));

// ---------- the worker, for the canvas and the tray ----------

let inserters = 0;
let worker: Worker | null = null;
let idle = 0;
let seq = 0;
const asked = new Map<number, { done: (r: PrepareResult) => void }>();

function prepare(file: Blob): Promise<Prepared> {
  window.clearTimeout(idle);
  if (!worker) {
    worker = new Worker(new URL('./imageWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<PrepareResult>) => {
      asked.get(e.data.id)?.done(e.data);
      asked.delete(e.data.id);
      // Its memory (the last large picture) goes with it 30 s after the last one.
      if (!asked.size)
        idle = window.setTimeout(() => {
          worker?.terminate();
          worker = null;
        }, 30_000);
    };
    worker.onerror = () => {
      for (const [id, a] of asked) a.done({ id, ok: false, message: 'the picture could not be read' });
      asked.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    asked.set(id, { done: (r) => (r.ok ? resolve(r) : reject(new Error(r.message))) });
    worker!.postMessage({ id, file } satisfies PrepareRequest);
  });
}

async function keepSeen(list: [string, Blob][]): Promise<void> {
  try {
    const cache = await caches.open('bento-media');
    for (const [id, blob] of list) await cache.put(`/api/media/${id}`, new Response(blob, { headers: { 'Content-Type': blob.type } }));
  } catch {
    /* no such storage: it shows once it is at the server */
  }
}

/** Store a picture that is ready. `step`: 0 to 1. */
async function upload(p: Prepared, step: (done: number) => void = () => {}): Promise<Stored> {
  const asset = newId();
  const parts = [[`${asset}-s`, p.small, 0.1], [`${asset}-m`, p.mid, 0.3], [asset, p.image, 1]] as const;
  // Seen on this device: it shows without a connection too (src/sw/sw.js).
  await keepSeen(parts.map(([id, blob]) => [id, blob]));
  try {
    await busy(
      (async () => {
        for (const [id, blob, done] of parts) {
          await api.putMedia(id, blob);
          step(done);
        }
      })(),
    );
  } catch (err) {
    if (!(err instanceof ApiError) || err.status) throw new Error((err as Error).message || 'the picture could not be stored');
    // No connection: the picture waits on the list of changes, and is on the canvas already.
    for (const [id, blob] of parts) void queue(`media:${id}`, { path: `/api/media/${id}`, body: blob, type: blob.type });
    step(1);
  }
  localPreviews.set(asset, URL.createObjectURL(p.mid));
  return { asset, w: p.w, h: p.h };
}

/** A picture for the tray: ready and stored. */
export const storeImage = (file: Blob): Promise<Stored> => busy(prepare(file).then((p) => upload(p)));

// ---------- onto the canvas ----------

interface Job {
  key: number;
  batch: number;
  count: number;
  file: Blob;
  name: string;
  place: (w: number, h: number) => Point;
}

export class ImageInserter {
  readonly ghosts = new Signal<Ghost[]>([]);
  private queue: Job[] = [];
  private running = false;
  private keys = 0;
  private gone = false;
  private readonly hold = `canvaspictures:${++inserters}`;

  constructor(
    private readonly session: Session,
    private readonly onError: (msg: string) => void,
    private readonly onAdded: (ids: string[], batch: number) => void,
  ) {}

  /** Several pictures at `at`: rows of 5; one alone stands in the middle of the point. */
  private layout(at: Point, count: number): (w: number, h: number) => Point {
    let x = at.x;
    let y = at.y;
    let rowH = 0;
    let n = 0;
    return (w, h) => {
      if (count === 1) return { x: at.x - w / 2, y: at.y - h / 2 };
      if (n > 0 && n % ROW_MAX === 0) {
        x = at.x;
        y += rowH + GAP;
        rowH = 0;
      }
      const p = { x, y };
      x += w + GAP;
      rowH = Math.max(rowH, h);
      n++;
      return p;
    };
  }

  /** Longest side of a new picture on the canvas: it fits the view. The stored one keeps its size. */
  maxSide: (count: number) => number = () => Infinity;

  private shown(w: number, h: number, count: number): { w: number; h: number } {
    const s = Math.min(1, this.maxSide(count) / Math.max(w, h));
    return { w: Math.round(w * s), h: Math.round(h * s) };
  }

  addFiles(files: File[], at: Point): void {
    const imgs = imageFiles(files);
    if (imgs.length < files.length) this.onError(files.length === 1 ? 'Only pictures can be added.' : `${files.length - imgs.length} files are no pictures and were left out.`);
    if (!imgs.length) return;
    const place = this.layout(at, imgs.length);
    const batch = ++this.keys;
    for (const f of imgs) this.queue.push({ key: ++this.keys, batch, count: imgs.length, file: f, name: f.name || 'The picture', place });
    void this.run();
  }

  /** A picture that is stored already (the tray), in the middle of the point. */
  place(img: Stored, at: Point): void {
    const { w, h } = this.shown(img.w, img.h, 1);
    this.add(img, { x: at.x - w / 2, y: at.y - h / 2 }, w, h, ++this.keys);
  }

  private add(img: Stored, at: Point, w: number, h: number, batch: number): void {
    const el = imageElement(img.asset, img.w, img.h, Math.round(at.x), Math.round(at.y), topKeys(this.session, 1)[0]);
    el.w = w;
    el.h = h;
    if (localPreviews.has(img.asset)) previewOn.set(img.asset, this.session.id);
    // The canvas was left (or closed and opened again) while the picture was on its way.
    if (this.gone) return addLate(this.session.id, el);
    markFresh([el.id]);
    // A step of its own, also in the middle of a drag or of a text that is typed.
    this.session.aside(() => {
      addElements(this.session, [el]);
      this.onAdded([el.id], batch);
    });
  }

  private setGhost(key: number, g: Omit<Ghost, 'key'> | null): void {
    if (this.gone) return;
    const list = this.ghosts.value.filter((x) => x.key !== key);
    this.ghosts.set(g ? [...list, { key, ...g }] : list);
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    holdSave(this.hold, true);
    while (this.queue.length) {
      const job = this.queue.shift()!;
      try {
        await this.one(job);
      } catch (err) {
        this.onError(`${job.name}: ${(err as Error).message}.`);
      } finally {
        this.setGhost(job.key, null);
      }
    }
    this.running = false;
    holdSave(this.hold, false);
  }

  private async one(job: Job): Promise<void> {
    const ready = await prepare(job.file);
    const { w, h } = this.shown(ready.w, ready.h, job.count);
    const at = job.place(w, h);
    const url = URL.createObjectURL(ready.mid);
    try {
      const ghost = (progress: number) => this.setGhost(job.key, { ...at, w, h, progress, url });
      ghost(0.03);
      const stored = await upload(ready, ghost);
      this.add(stored, at, w, h, job.batch);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** The canvas was left. (What is on its way still goes onto it: addLate.) */
  destroy(): void {
    this.gone = true;
  }
}

// ---------- web addresses ----------

export interface Link {
  url: string;
  title: string;
}

const ONLY_URL = /^https?:\/\/\S+$/i;

/** The web addresses in what was pasted or dropped, when it is nothing else: one or a few lines
 *  that are each an address, or a link that was dragged out of a page (with its words). */
export function linksIn(data: DataTransfer): Link[] {
  const lines = (data.getData('text/uri-list') || data.getData('text/plain'))
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));
  if (!lines.length || !lines.every((s) => ONLY_URL.test(s) && s.length <= 2000)) return [];
  const words = new Map<string, string>();
  const html = data.getData('text/html');
  if (html) {
    for (const a of new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a[href]')) {
      const said = a.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      if (said && !ONLY_URL.test(said)) words.set((a.getAttribute('href') ?? '').trim(), said.slice(0, 200));
    }
  }
  return [...new Set(lines)].slice(0, 30).map((url) => ({ url, title: words.get(url) ?? '' }));
}
