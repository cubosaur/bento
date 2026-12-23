import { desktop } from './desktop';
import { hasKept, syncedFields } from './prefs';
import { Signal } from './signal';

/* How Bento gets a new version (Settings, About). Two switches, one for all devices:
 *
 *  - Enable automatic updates (on at first): Bento looks for a new version by itself and offers
 *    it. Off: nothing happens by itself; "Check for updates" still looks.
 *  - Receive immediate updates (off at first): every version as soon as it is out. Off: the weekly
 *    release. This one is about the Windows app: the page of a server is always as new as its
 *    server, so an open window is told whenever that has a newer one. */

export interface UpdatePrefs {
  auto: boolean;
  now: boolean;
}

const KEY = 'bento.updates';
const tidy = (kept: Partial<UpdatePrefs>): UpdatePrefs => ({ auto: kept.auto !== false, now: kept.now === true });

function read(): UpdatePrefs {
  try {
    return tidy((JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<UpdatePrefs> | null) ?? {});
  } catch {
    return tidy({});
  }
}

export const updatePrefs = new Signal<UpdatePrefs>(read());

/** The Windows app looks for a new app every hour too, also while no page asks: it keeps both. */
function tell(): void {
  void desktop?.updatePrefs?.(updatePrefs.value.auto, updatePrefs.value.now).catch(() => {});
}

function keep(change: Partial<UpdatePrefs>): void {
  updatePrefs.set(tidy({ ...updatePrefs.value, ...change }));
  try {
    localStorage.setItem(KEY, JSON.stringify(updatePrefs.value));
  } catch {
    /* no storage: it holds until the page is closed */
  }
  tell();
}

const shareFields = syncedFields<UpdatePrefs>('updates', updatePrefs, keep, tidy, () => hasKept(KEY));
tell();

export function setUpdatePrefs(change: Partial<UpdatePrefs>): void {
  keep(change);
  shareFields(change);
}
