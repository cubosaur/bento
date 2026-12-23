/// <reference lib="webworker" />
/* Makes a picture ready in a worker: at most 4096 px, JPEG, or WebP when it has
 * transparent pixels; a copy of 1024 px and one of 240 px, both WebP. The picture that was dropped
 * is not kept as it was: no place, no camera, nothing else that a file can carry goes along. */

import { IMAGE_MAX_SIDE, PREVIEW_MAX_SIDE, THUMB_MAX_SIDE } from './model';

const JPEG_QUALITY = 0.9;
const WEBP_QUALITY = 0.9;
const SMALL_QUALITY = 0.82;
/** The server takes 10 MB. */
const MAX_BYTES = 10 * 1024 * 1024;

export interface PrepareRequest {
  id: number;
  file: Blob;
}

export interface Prepared {
  image: Blob;
  mid: Blob;
  small: Blob;
  w: number;
  h: number;
}

export type PrepareResult = ({ id: number; ok: true } & Prepared) | { id: number; ok: false; message: string };

class Refuse extends Error {}

const isGif = (h: Uint8Array) => h[0] === 0x47 && h[1] === 0x49 && h[2] === 0x46 && h[3] === 0x38;
const isJpeg = (h: Uint8Array) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff;

async function encode(canvas: OffscreenCanvas, type: string, quality: number): Promise<Blob> {
  const blob = await canvas.convertToBlob({ type, quality });
  // (A browser without this encoder gives a PNG: larger, but it shows.)
  if (blob.size > MAX_BYTES && quality > 0.5) return encode(canvas, type, quality - 0.2);
  return blob;
}

/** Free the pixels of a canvas now: a worker can wait long for its next garbage collection, and a
 *  step of a large picture is 50 to 100 MB. */
function release(c: OffscreenCanvas): void {
  c.width = 0;
  c.height = 0;
}

/** Scale down in steps of 2 for a sharp result, then the last step. The steps are freed; the
 *  source stays as it is. */
function drawScaled(src: CanvasImageSource, sw: number, sh: number, w: number, h: number): OffscreenCanvas {
  let cur: CanvasImageSource = src;
  let cw = sw;
  let ch = sh;
  while (cw / 2 > w && ch / 2 > h) {
    const nw = Math.round(cw / 2);
    const nh = Math.round(ch / 2);
    const step = new OffscreenCanvas(nw, nh);
    const sctx = step.getContext('2d')!;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(cur, 0, 0, nw, nh);
    if (cur !== src) release(cur as OffscreenCanvas);
    cur = step;
    cw = nw;
    ch = nh;
  }
  const out = new OffscreenCanvas(w, h);
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, 0, 0, w, h);
  if (cur !== src) release(cur as OffscreenCanvas);
  return out;
}

/** A pixel that is not fully opaque. Read in strips: one read of a 4096 px picture is 64 MB. */
function hasTransparentPixels(canvas: OffscreenCanvas): boolean {
  const ctx = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  for (let y = 0; y < h; y += 256) {
    const data = ctx.getImageData(0, y, w, Math.min(256, h - y)).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  }
  return false;
}

async function prepare(file: Blob): Promise<Prepared> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (isGif(head)) throw new Refuse('GIFs cannot be added yet');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Refuse('this kind of picture cannot be read');
  });
  const s = Math.min(1, IMAGE_MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s));
  const h = Math.max(1, Math.round(bmp.height * s));
  let canvas: OffscreenCanvas;
  try {
    canvas = drawScaled(bmp, bmp.width, bmp.height, w, h);
  } finally {
    bmp.close();
  }
  /** A smaller copy with this longest side. */
  const copy = async (side: number): Promise<Blob> => {
    const k = Math.min(1, side / Math.max(w, h));
    if (k === 1) return encode(canvas, 'image/webp', SMALL_QUALITY);
    const c = drawScaled(canvas, w, h, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    try {
      return await encode(c, 'image/webp', SMALL_QUALITY);
    } finally {
      release(c);
    }
  };
  try {
    const alpha = !isJpeg(head) && hasTransparentPixels(canvas);
    const image = await encode(canvas, alpha ? 'image/webp' : 'image/jpeg', alpha ? WEBP_QUALITY : JPEG_QUALITY);
    return { image, mid: await copy(PREVIEW_MAX_SIDE), small: await copy(THUMB_MAX_SIDE), w, h };
  } finally {
    release(canvas);
  }
}

self.onmessage = async (e: MessageEvent<PrepareRequest>) => {
  const { id, file } = e.data;
  let out: PrepareResult;
  try {
    out = { id, ok: true, ...(await prepare(file)) };
  } catch (err) {
    out = { id, ok: false, message: err instanceof Refuse ? err.message : 'the picture could not be read' };
  }
  self.postMessage(out);
};
