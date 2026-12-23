// Pictures of the weekly notes (until 1.69 of the canvas): stored in R2 through /api/media.

import { api, newId } from '../../lib/api';
import { busy } from '../../lib/saver';

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
/** A larger picture is made smaller before it is stored. */
const MAX_IMAGE_SIDE = 2400;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** An image file ready to store: smaller when it is very large. */
async function prepareImage(file: File): Promise<{ blob: Blob; w: number; h: number }> {
  const bmp = await createImageBitmap(file);
  const w = bmp.width;
  const h = bmp.height;
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(w, h));
  if (file.type === 'image/gif' || (scale === 1 && file.size <= 1_500_000)) {
    bmp.close();
    return { blob: file, w, h };
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp', 0.9));
  const size = { w: canvas.width, h: canvas.height };
  canvas.width = 0;
  if (!out || !IMAGE_TYPES.includes(out.type) || (scale === 1 && out.size >= file.size)) return { blob: file, w, h };
  return { blob: out, ...size };
}

/** Pictures stored on this device before the server has them (shown at once). */
export const localUrls = new Map<string, string>();

export interface Stored {
  asset: string;
  w: number;
  h: number;
}

/** Store a picture. Throws with a short reason when it cannot be. */
export async function storeImage(file: File): Promise<Stored> {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error('only PNG, JPEG, WebP and GIF pictures can be added');
  const asset = newId();
  const { blob, w, h } = await prepareImage(file);
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('it is larger than 10 MB');
  await busy(api.putMedia(asset, blob));
  localUrls.set(asset, URL.createObjectURL(blob));
  return { asset, w, h };
}

export const imageFiles = (files: Iterable<File> | null | undefined): File[] => [...(files ?? [])].filter((f) => f.type.startsWith('image/'));

/** Pick picture files (the dialog of the system). Gives none when it is closed. */
export function pickImages(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = IMAGE_TYPES.join(',');
    input.multiple = true;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}
