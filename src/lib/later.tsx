import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { saveAll } from './desktop';
import { whenIdle } from './store';

/* Parts of Bento that load after the start (1.99, for a faster start): the pages of the tabs,
 * Settings, the text of What's new. Each is a file of its own, whose name changes with a build.
 *
 * A window stays open for days and a deploy takes the files of its build away, so a part that is
 * asked for late can be gone; without a connection none can be had. React's `lazy` then takes the
 * whole page away (1.101, found before 1.99 was live). So:
 *   - once Bento shows, the parts are fetched one after the other while the page is idle: after a
 *     moment the window has all of them (`warmParts`);
 *   - a part that cannot be had says so in its place, the rest of Bento stays;
 *   - when the server has another version, Bento saves and loads anew, on the tab that was asked for. */

const parts: (() => Promise<unknown>)[] = [];
/** A part that is no component (the text of What's new): fetched ahead with the others. */
export const alsoLater = (get: () => Promise<unknown>): void => void parts.push(get);

let warm = false;
/** Fetch the parts ahead (App.tsx: once the loading screen is gone). */
export function warmParts(): void {
  if (warm) return;
  warm = true;
  const left = [...parts];
  const next = (): void => {
    const get = left[0];
    if (!get) return;
    // Out of view (the widgets of the phone ask a page nobody sees), or no connection: later.
    if (document.visibilityState !== 'visible') return again();
    whenIdle(() => void get().then(() => (left.shift(), next()), again));
  };
  const again = (): void => {
    const go = () => {
      if (document.visibilityState !== 'visible') return;
      window.removeEventListener('online', go);
      window.removeEventListener('focus', go);
      document.removeEventListener('visibilitychange', go);
      next();
    };
    window.addEventListener('online', go);
    window.addEventListener('focus', go);
    document.addEventListener('visibilitychange', go);
  };
  next();
}

const RELOAD_KEY = 'bento.parts.reload';

/** A part could not be had. The server has another version than this page (its files are gone):
 *  save and load that one. `asked`: the person asked again, so also when it is the same version.
 *  Not twice in a minute by itself. Gives false when Bento stays as it is. */
async function loadAnew(asked: boolean): Promise<boolean> {
  try {
    const res = await fetch('/version.json', { cache: 'no-store', credentials: 'same-origin' });
    const { version } = (await res.json()) as { version?: string };
    if (!version || (!asked && (version === __APP_VERSION__ || Date.now() - Number(sessionStorage.getItem(RELOAD_KEY)) < 60_000))) return false;
    if (!(await saveAll(5000))) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    location.reload();
    return true;
  } catch {
    return false;
  }
}

/** A component that loads when it is first drawn (or before, by `warmParts`). */
export function later<P extends object>(load: () => Promise<ComponentType<P>>): (props: P) => ReactNode {
  let part: ComponentType<P> | null = null;
  let running: Promise<ComponentType<P>> | null = null;
  const get = (): Promise<ComponentType<P>> =>
    part
      ? Promise.resolve(part)
      : (running ??= load()
          .then((p) => (part = p))
          .finally(() => (running = null)));
  parts.push(get);

  return function Later(props: P) {
    const [state, setState] = useState<'loading' | 'here' | 'failed'>(part ? 'here' : 'loading');
    const [tries, setTries] = useState(0);
    useEffect(() => {
      if (part) return setState('here');
      let gone = false;
      get().then(
        () => !gone && setState('here'),
        () => void loadAnew(tries > 0).then((on) => !gone && !on && setState('failed')),
      );
      return () => {
        gone = true;
      };
    }, [tries]);
    // The connection is back: by itself.
    useEffect(() => {
      if (state !== 'failed') return;
      const on = () => void get().then(() => setState('here'), () => undefined);
      window.addEventListener('online', on);
      return () => window.removeEventListener('online', on);
    }, [state]);
    const Part = part;
    if (Part) return <Part {...props} />;
    if (state !== 'failed') return null;
    return (
      <div className="empty-state panel" role="alert">
        <p>This page could not be loaded.</p>
        <button
          className="btn primary"
          onClick={() => {
            setState('loading');
            setTries((n) => n + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  };
}
