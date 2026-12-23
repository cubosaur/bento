/* The text size of all of Bento (Settings, Appearance; version 1.115):
 * CSS `zoom` on <html>, 1 at Standard. lib/look.ts sets it, index.html before the first
 * paint.
 *
 * With a zoom there are two kinds of pixels. The browser measures in pixels of the window:
 * getBoundingClientRect, clientX and clientY of an event, innerWidth and innerHeight,
 * elementFromPoint. The page sets and reads its own, `zoom` times smaller: a style (left, top,
 * width, a translate), scrollTop, offsetWidth and offsetHeight, a length of app.css or of the code
 * (an hour of the calendar). What is measured and then put into a style or a scroll, or held
 * against a length of the page, goes through `inPage` first (a ratio of two measures does not:
 * both are of the same kind). The menus, the tips, the frame and the copies under the pointer
 * do it where they are placed. This file imports nothing, so every file can ask it. */

let factor = Number(document.documentElement.style.getPropertyValue('--zoom')) || 1;

/** The zoom of the page now (1 at Standard). */
export const zoom = (): number => factor;

/** Pixels of the window (measured) as pixels of the page (a style, a scroll, a length of the page). */
export const inPage = (px: number): number => px / factor;

/** Puts the zoom on the page (lib/look.ts). `--zoom` is for app.css: 100vw and 100vh are lengths
 *  of the window, `calc(100vw / var(--zoom))` the width of the window in pixels of the page. */
export function setZoom(z: number): void {
  factor = z;
  const root = document.documentElement;
  root.style.zoom = z === 1 ? '' : String(z);
  root.style.setProperty('--zoom', String(z));
}
