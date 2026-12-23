import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TOUCH_DEVICE } from '../lib/app';
import { parseChangelog, type ChangeSection } from '../lib/changelog';
import { closeAnyway, closeStuck, closeWindow, desktop, desktopPromptOff, dismissDesktopPrompt, keepOpen, onWindows, saveAll } from '../lib/desktop';
import { WINDOWS_APP } from '../lib/links';
import { alsoLater } from '../lib/later';
import { retryFailed, saveState } from '../lib/saver';
import { dropToast, Signal, toast, toasts, useSignal } from '../lib/signal';
import { updatePrefs } from '../lib/updates';
import { Icon } from './Icon';
import { Logo } from './Logo';

export const APP_VERSION = __APP_VERSION__;
export const shortVersion = (v: string) => v.split('.').slice(0, 2).join('.');

/** The save state: only a dot. Green when your changes are saved, orange while Bento
 *  saves, red when a save failed: always the same dot. Its text is its tip; on a touch device,
 *  where no tip shows, a tap says it. A click on a red dot tries again. It sits at the foot of the
 *  sidebar, right of Settings. */
export function SaveDot() {
  const state = useSignal(saveState);
  const kind = state.kind === 'error' ? 'failed' : state.kind === 'waiting' ? 'saving' : state.kind;
  const again = state.kind === 'waiting' && state.signin;
  const text =
    state.kind === 'saved'
      ? 'All changes are synced.'
      : state.kind === 'saving'
        ? 'Syncing…'
        : state.kind === 'waiting'
          ? [state.count ? `${state.count} ${state.count === 1 ? 'change is' : 'changes are'} not synced yet.` : '', again ? `Your sign-in has ended: ${TOUCH_DEVICE ? 'tap' : 'click'} the dot to sign in.` : ''].filter(Boolean).join(' ')
          : `Not saved: ${state.reason}. Click the dot to try again.`;
  const press = () => {
    if (TOUCH_DEVICE) toast(text, false, { kind: 'save' });
    if (state.kind === 'error') retryFailed();
    // (What waits is on this device: it is sent after the sign-in.)
    if (again) void saveAll().then((ok) => ok && location.reload());
  };
  return (
    <span className={`save-state ${kind}`} role="status" tabIndex={0} aria-label={text} title={text} onClick={press} style={state.kind === 'error' || again ? { cursor: 'pointer' } : undefined}>
      <span className="status-dot" />
    </span>
  );
}

/** A dialog in the middle of the window. A press outside it or Esc closes it. */
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean | 'news' }) {
  const backdrop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A menu that is open on the dialog closes first.
      if (e.key !== 'Escape' || document.querySelector('[data-popover]')) return;
      // Only the dialog on top: one over another closes alone (until 1.76 both went).
      const all = document.querySelectorAll('.dialog-backdrop');
      if (all[all.length - 1] !== backdrop.current) return;
      // A field of the dialog that is being written in closes first, and the dialog stays (until
      // 1.76 Escape in a title of Import from Teams closed the whole import). The field's own
      // Escape still runs; nothing behind the dialog takes the key.
      const field = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('input, textarea, [contenteditable="true"]');
      if (field && backdrop.current?.contains(field)) {
        e.preventDefault();
        field.blur();
        return;
      }
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div ref={backdrop} className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${wide === 'news' ? ' news' : wide ? ' wide' : ''}`} role="dialog" aria-label={title}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** A text of the change log: **words** in it are bold. */
function withBold(text: string): ReactNode {
  return text.split('**').map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));
}

let changelogCache: ChangeSection[] | null = null;
let changelogLoading: Promise<ChangeSection[]> | null = null;
function loadChangelog(): Promise<ChangeSection[]> {
  if (changelogCache) return Promise.resolve(changelogCache);
  return (changelogLoading ??= import('../../CHANGELOG.md?raw')
    .then((m) => (changelogCache = parseChangelog(m.default)))
    .finally(() => (changelogLoading = null)));
}
alsoLater(loadChangelog);

/** The change log (CHANGELOG.md). A line only for the desktop or only for Android has a small
 *  screen or phone after its version (1.48). The window grows with the window of Bento: on a wide one the
 *  groups of a day stand next to each other, in three columns of one width (1.37):
 *  New, Improved and Fixed always in their own column, also when a day has no line in one. */
export function WhatsNew({ onClose }: { onClose: () => void }) {
  const [sections, setSections] = useState<ChangeSection[]>(() => changelogCache ?? []);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (changelogCache) return;
    let gone = false;
    loadChangelog().then(
      (list) => !gone && setSections(list),
      () => !gone && setMissing(true),
    );
    return () => {
      gone = true;
    };
  }, []);
  return (
    <Dialog title="What's new in Bento" onClose={onClose} wide="news">
      {/* (A text to read: its words can be picked and copied.) */}
      <div className="dialog-scroll selectable">
        {missing && <p className="dim">This could not be loaded.</p>}
        {sections.map((s) => (
          <section key={s.heading} className="cl-section">
            <h3>{s.heading}</h3>
            <div className="cl-groups">
            {s.groups.map((g) => (
              <div key={g.label} className={`cl-group cl-g-${g.label.toLowerCase()}`}>
                <span className={`cl-label cl-${g.label.toLowerCase()}`}>{g.label}</span>
                <ul>
                  {g.lines.map((l, i) => (
                    <li key={i}>
                      <span className="cl-version">{l.version}</span>{' '}
                      {l.platform && (
                        <span className="cl-pf" title={l.platform === 'desktop' ? 'Desktop' : 'Android'}>
                          <Icon name={l.platform === 'desktop' ? 'desktop' : 'phone'} size={14} />
                        </span>
                      )}{' '}
                      <strong>{l.title}</strong> {withBold(l.text)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

const CHECK_EVERY_MS = 10 * 60 * 1000;
/** Back in the window: look again when the last look is older than this. */
const CHECK_GAP_MS = 60 * 1000;
const LATER_MS = 60 * 60 * 1000;

/** A newer Bento that is on the server (its version), or null. */
export const nextVersion = new Signal<string | null>(null);
/** The Windows app: the version of an app update that is downloaded and ready, or null. */
const appNext = new Signal<string | null>(null);
/** Goes up to make the update pop-up move: "it is here" (Check for updates while it shows). */
const updateNudge = new Signal(0);

/** "Check for updates" found what the pop-up already offers: the pop-up shows (again) and
 *  moves, instead of a second message on top of it. False: there is no update to show. */
export function nudgeUpdate(): boolean {
  if (!nextVersion.value && !appNext.value) return false;
  clearLater();
  updateNudge.set(updateNudge.value + 1);
  return true;
}
/** "Later": the pop-up stays away for an hour, for the versions it showed. A newer one shows. */
const later = new Signal<{ what: string; until: number } | null>(null);
let laterTimer = 0;
let lastCheck = 0;

function clearLater(): void {
  window.clearTimeout(laterTimer);
  laterTimer = 0;
  later.set(null);
}

function hideLater(what: string): void {
  window.clearTimeout(laterTimer);
  const until = Date.now() + LATER_MS;
  later.set({ what, until });
  laterTimer = window.setTimeout(() => {
    laterTimer = 0;
    if (later.value?.what === what) later.set(null);
  }, LATER_MS);
}

/** Is a newer Bento on the server? In the Windows app the app looks for a new app too (a new
 *  Bento often comes with one). "offline": no connection, or signed out. */
export async function checkForUpdate(): Promise<'new' | 'none' | 'offline'> {
  lastCheck = Date.now();
  if (later.value && Date.now() >= later.value.until) clearLater();
  try {
    const res = await fetch('/version.json', { cache: 'no-store', credentials: 'same-origin' });
    const { version } = (await res.json()) as { version: string };
    if (!version) return 'offline';
    void desktop?.checkUpdate().catch(() => {});
    if (version === APP_VERSION) return 'none';
    nextVersion.set(version);
    return 'new';
  } catch {
    return 'offline';
  }
}

/** "Check for updates" in Settings: look now, and a pop-up that was put away shows again. */
export function checkForUpdateNow(): Promise<'new' | 'none' | 'offline'> {
  clearLater();
  return checkForUpdate();
}

/** The update pop-up, at the bottom centre of the window: it shows when a newer Bento is
 *  on the server, and in the Windows app also when a newer app is downloaded and ready. Bento
 *  looks at the start, every 10 minutes, and when the window comes back (to the front, or from
 *  minimized), unless automatic updates are off (lib/updates.ts): then only "Check for updates"
 *  looks. */
export function UpdatePopup() {
  const next = useSignal(nextVersion);
  const app = useSignal(appNext);
  const setApp = (v: string | null) => appNext.set(v);
  const nudge = useSignal(updateNudge);
  const hidden = useSignal(later);
  const { auto, now } = useSignal(updatePrefs);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    const onReady = (e: Event) => setApp(String((e as CustomEvent).detail || '') || null);
    window.addEventListener('hq-app-update', onReady);
    desktop.updateReady().then(setApp, () => {});
    return () => window.removeEventListener('hq-app-update', onReady);
  }, []);

  // Turned off, or back to the weekly release: what was offered by itself goes (the app lets go of
  // what it had downloaded too).
  const was = useRef({ auto, now });
  useEffect(() => {
    const before = was.current;
    was.current = { auto, now };
    if (before.auto && !auto) nextVersion.set(null);
    if ((before.auto && !auto) || (before.now && !now)) appNext.set(null);
  }, [auto, now]);

  // (Again when a switch moves: more may be there now.)
  useEffect(() => {
    if (!auto) return;
    void checkForUpdate();
    const timer = window.setInterval(() => void checkForUpdate(), CHECK_EVERY_MS);
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      if (later.value && Date.now() >= later.value.until) clearLater();
      if (Date.now() - lastCheck > CHECK_GAP_MS) void checkForUpdate();
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, [auto, now]);

  const what = `${next ?? ''}|${app ?? ''}`;
  if ((!next && !app) || (hidden && hidden.what === what && Date.now() < hidden.until)) return null;
  const update = async () => {
    setBusy(true);
    // "Your changes are automatically saved": the update waits for them, and does not start
    // while something is not saved.
    if (!(await saveAll(5000))) {
      setBusy(false);
      toast('Your last changes are not saved yet, so Bento did not update. Try again in a moment.', true);
      return;
    }
    if (app && desktop) {
      try {
        await desktop.installUpdate();
        return; // the app closes now, and starts again as the new version
      } catch {
        /* the installer did not start: at least load the new page */
      }
    }
    location.reload();
  };
  const title = app
    ? `Bento app ${shortVersion(app)} is ready. Click to update. Your changes are automatically saved, and Bento closes, updates and opens again in the same place.`
    : `Bento ${shortVersion(next!)} is ready. Click to update. Your changes are automatically saved and you'll be brought back to the same place.`;
  return (
    <div key={nudge} className={`update-pop${nudge ? ' nudged' : ''}`} role="status">
      <span className="update-icon">
        <Icon name="update" size={18} />
      </span>
      <span className="update-text">A new update is available. Your changes are saved automatically.</span>
      <button className="btn update update-go" title={title} disabled={busy} onClick={update}>
        {busy ? 'Updating…' : 'Update'}
      </button>
      <button className="icon-btn update-later" aria-label="Later" title="Later (it comes back in an hour)" onClick={() => hideLater(what)}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

/** The window of the Windows app should close (the close button, Quit in the tray), but after
 *  five seconds not everything is saved (lib/desktop.ts). Bento closes by itself as soon as it
 *  is; here the person keeps it open, or closes it as it is. */
export function CloseWarning() {
  const stuck = useSignal(closeStuck);
  const state = useSignal(saveState);
  if (!stuck) return null;
  return (
    <Dialog title="Your changes are not saved yet" onClose={keepOpen}>
      <p>{state.kind === 'error' ? 'Bento could not save them. It keeps trying, and closes as soon as they are saved.' : 'Bento is still saving them, and closes as soon as they are saved.'}</p>
      <div className="actions">
        <button className="btn" onClick={closeAnyway}>
          Close anyway
        </button>
        <button className="btn primary" autoFocus onClick={keepOpen}>
          Keep Bento open
        </button>
      </div>
    </Dialog>
  );
}

/** In a browser on Windows: the offer to download the Windows app, at the bottom right. It
 *  stays away once it is closed or the download starts (Settings keeps the download). Never in
 *  the app itself, and not on the phone. */
export function DesktopPrompt() {
  const off = useSignal(desktopPromptOff);
  if (desktop || !onWindows || off) return null;
  return (
    <div className="desk-pop" role="complementary" aria-label="Bento for Windows">
      <Logo size={36} boxed />
      <span className="desk-text">
        <b>Get Bento for Windows</b>
        <span className="dim">Its own window, and an icon on your desktop.</span>
      </span>
      <a className="btn update" href={WINDOWS_APP} onClick={dismissDesktopPrompt}>
        <Icon name="download" size={15} />
        Download
      </a>
      <button className="icon-btn update-later" aria-label="Close" title="Close (the download stays in Settings)" onClick={dismissDesktopPrompt}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

/** The Windows app has no Windows title bar: the title bar of the page moves the window
 *  (drag, double-click for full size) and has the window buttons. */
export function onTitleBarMouseDown(e: React.MouseEvent): void {
  if (!desktop || e.button !== 0 || (e.target as HTMLElement).closest('button, a, input')) return;
  if (e.detail === 2) void desktop.toggleMaximize();
  // (Held by its only tab: let go over the title bar of another window, the tab goes there.)
  else void desktop.startDrag(!!(e.target as HTMLElement).closest('.tab'));
}

export function WindowButtons() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const read = () => void desktop?.isMaximized().then(setMaximized, () => {});
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  if (!desktop) return null;
  return (
    <div className="winbtns">
      <button className="winbtn" aria-label="Minimize" title="Minimize" onClick={() => void desktop!.minimize()}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M0 5h10" stroke="currentColor" />
        </svg>
      </button>
      <button className="winbtn" aria-label={maximized ? 'Restore' : 'Maximize'} title={maximized ? 'Restore' : 'Maximize'} onClick={() => void desktop!.toggleMaximize()}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          {maximized ? <path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" fill="none" stroke="currentColor" /> : <path d="M.5 .5h9v9h-9z" fill="none" stroke="currentColor" />}
        </svg>
      </button>
      <button className="winbtn close" aria-label="Close" title="Close" onClick={() => void closeWindow()}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M0 0l10 10M10 0L0 10" stroke="currentColor" />
        </svg>
      </button>
    </div>
  );
}

export function Toasts() {
  const list = useSignal(toasts);
  return (
    <div className="toasts">
      {list.map((t) => (
        <div key={t.id} className={`toast panel${t.error ? ' error' : ''}${t.icon ? ' tell' : ''}${t.action ? ' act' : ''}`} role={t.error ? 'alert' : 'status'} onClick={() => dropToast(t.id)}>
          {t.icon && <Icon name={t.icon} size={16} />}
          {t.text}
          {t.strong && <b> {t.strong}</b>}
          {t.action && (
            <button className="btn small" onClick={t.action.run}>
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
