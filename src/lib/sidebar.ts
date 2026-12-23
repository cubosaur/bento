import { hasKept, share, synced } from './prefs';
import { Signal } from './signal';

/* The sidebar opens over the page from the menu button and goes away after a pick. A pin at its
 * foot keeps it open next to the page (App.tsx): not on a phone and not in a narrow window, where
 * there is no room for it. One for all devices, and kept on this device for the first paint. On a
 * new Bento it is not pinned. */

const KEY = 'bento.sidebar.pin';

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export const sidebarPin = new Signal<boolean>(read());

function keep(on: boolean): void {
  sidebarPin.set(on);
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* no storage: it holds until the page is closed */
  }
}

synced<boolean>({ name: 'sidebar.pin', get: () => sidebarPin.value, apply: keep, parse: (v) => (typeof v === 'boolean' ? v : undefined), stored: () => hasKept(KEY) });

export function setSidebarPin(on: boolean): void {
  keep(on);
  share('sidebar.pin');
}
