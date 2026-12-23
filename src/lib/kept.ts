import { android } from './android';
import { copyClear } from './store';
import { desktop } from './desktop';

/* Bento opens without a connection: the browser keeps its page (public name /sw.js, src/sw/sw.js).
 * The two apps look first whether the server can be reached; this page tells them that it is kept,
 * so they open it anyway. */

const tell = (kept: boolean): void => {
  void desktop?.pageHere?.(kept).catch(() => undefined);
  void android?.pageHere?.(kept).catch(() => undefined);
};

export function keepPage(): void {
  // (A Bento on this PC: its server is in the app, and always there.)
  if (location.hostname === 'bento.localhost') return tell(false);
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return tell(false);
  tell(!!navigator.serviceWorker.controller);
  navigator.serviceWorker.register('/sw.js').then(
    () => navigator.serviceWorker.ready.then(() => tell(true)),
    () => undefined,
  );
}

/** The copy of this device and the pictures it kept go. */
export async function clearKept(): Promise<void> {
  await copyClear();
  if ('caches' in window) await caches.delete('bento-media');
}
