import { mediaUrl } from '../../lib/api';

/* A picture on a canvas is three images of /api/media (images.ts makes them): the picture itself,
 * at most 4096 px, a copy of 1024 px (`-m`) that shows until the picture is large on the screen,
 * and one of 240 px (`-s`) for the cards of the canvases and the tray. They never change, so the
 * browser keeps them. */

/** The copies of the pictures that were added on this page: they show at once. */
export const localPreviews = new Map<string, string>();
/** The canvas each of them was added to (none: the tray). */
export const previewOn = new Map<string, string>();

/** A locked canvas leaves no picture on the page. */
export function dropPreviews(gone: (board: string) => boolean): void {
  for (const [asset, board] of previewOn) {
    if (!gone(board)) continue;
    const url = localPreviews.get(asset);
    if (url) URL.revokeObjectURL(url);
    localPreviews.delete(asset);
    previewOn.delete(asset);
  }
}

export const imageUrl = (asset: string): string => mediaUrl(asset);
export const previewUrl = (asset: string): string => localPreviews.get(asset) ?? mediaUrl(`${asset}-m`);
export const thumbUrl = (asset: string): string => mediaUrl(`${asset}-s`);
