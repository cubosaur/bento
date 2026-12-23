import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { APP_VERSION, checkForUpdateNow, nudgeUpdate, shortVersion } from '../components/Panels';
import { Choice, OptionRow, SwitchRow } from '../components/SettingsKit';
import { api } from '../lib/api';
import { email, TOUCH_DEVICE } from '../lib/app';
import { hosting, isOnPc } from '../lib/hosting';
import { GITHUB, LICENCE, REPORT, WINDOWS_APP } from '../lib/links';
import { HostingSettings } from './HostingSettings';
import { desktop, desktopPrefs, dismissDesktopPrompt, onWindows, setDesktopPref, type DesktopPrefs } from '../lib/desktop';
import { contrastPref, motionPref, newTabLook, setContrast, setMotion, setNewTabLook, setTextSize, setTheme, textSize, themePref, type ContrastPref, type MotionPref, type NewTabLook, type TextSize, type ThemePref } from '../lib/look';
import { canNotify } from '../lib/notify';
import { toast, useSignal } from '../lib/signal';
import { clearKept } from '../lib/kept';
import { setUpdatePrefs, updatePrefs } from '../lib/updates';
import { usePlugins } from '../lib/plugins';
import { hasTabs } from '../lib/tabs';
import { NewTabPreview } from './NewTab';
import { NotificationsSettings } from './NotificationsSettings';
import { PluginsSettings } from './PluginsSettings';

/* Settings: what is about Bento as a whole (how it starts, its look, the data, the version), in
 * categories. What is about one plugin is with that plugin, under Plugins (PluginsSettings.tsx;
 * until the plugins the categories Meetings and Calendars held the cards of two of them). */

/** Light or dark (lib/look.ts), or as the device is set: icons (1.58). */
/** The four text sizes: a letter that grows, its word the tip. */
const SIZES: { id: TextSize; label: string; px: number }[] = [
  { id: 90, label: 'Small', px: 11 },
  { id: 100, label: 'Standard', px: 13 },
  { id: 115, label: 'Large', px: 15.5 },
  { id: 130, label: 'Larger', px: 18 },
];

/** How the pages show in a new tab: words, each with a picture of it as its tip. */
const NEW_TABS: { id: NewTabLook; label: string }[] = [
  { id: 'icons', label: 'Icons' },
  { id: 'cards', label: 'Cards' },
  { id: 'pages', label: 'Pages' },
];

function LookCard() {
  const pref = useSignal(themePref);
  const size = useSignal(textSize);
  const newTab = useSignal(newTabLook);
  return (
    <section className="set-card panel">
      <h3>Appearance</h3>
      <div className="set-switches">
        <OptionRow title="Theme" text="Light or dark, or as your device is set.">
          <Choice<ThemePref>
            label="Theme"
            value={pref}
            onChange={setTheme}
            options={[
              { id: 'system', label: 'System', icon: 'desktop' },
              { id: 'light', label: 'Light', icon: 'allDay' },
              { id: 'dark', label: 'Dark', icon: 'moon' },
            ]}
          />
        </OptionRow>
        <OptionRow
          title="Text size"
          text={
            TOUCH_DEVICE ? (
              'For all of Bento.'
            ) : (
              <>
                For all of Bento.{' '}
                <span className="keys">
                  <kbd>Ctrl</kbd> <kbd>+</kbd> <kbd>Ctrl</kbd> <kbd>−</kbd>
                </span>
              </>
            )
          }
        >
          <Choice<TextSize> label="Text size" className="sizes" value={size} onChange={setTextSize} options={SIZES.map((s) => ({ id: s.id, label: s.label, glyph: <span className="aa" style={{ fontSize: s.px }}>A</span> }))} />
        </OptionRow>
        {/* (Only the Windows app has tabs.) */}
        {hasTabs && (
          <OptionRow title="New tab" text="How your pages show in it.">
            <Choice<NewTabLook> label="New tab" value={newTab} onChange={setNewTabLook} options={NEW_TABS.map((o) => ({ ...o, preview: <NewTabPreview look={o.id} /> }))} />
          </OptionRow>
        )}
      </div>
    </section>
  );
}

/** Less motion and more contrast (lib/look.ts): as the device is set, or picked here. */
function AccessCard() {
  const motion = useSignal(motionPref);
  const contrast = useSignal(contrastPref);
  return (
    <section className="set-card panel">
      <h3>Accessibility</h3>
      <div className="set-switches">
        <OptionRow title="Motion" text="Keep Bento still, or go by the setting of your device.">
          <Choice<MotionPref>
            label="Motion"
            value={motion}
            onChange={setMotion}
            options={[
              { id: 'system', label: 'System', icon: 'desktop' },
              { id: 'reduce', label: 'Reduced', icon: 'motionReduced' },
              { id: 'full', label: 'Full', icon: 'motionFull' },
            ]}
          />
        </OptionRow>
        <OptionRow title="Contrast" text="Make text and lines stand out more, or go by the setting of your device.">
          <Choice<ContrastPref>
            label="Contrast"
            value={contrast}
            onChange={setContrast}
            options={[
              { id: 'system', label: 'System', icon: 'desktop' },
              { id: 'more', label: 'More', icon: 'contrastMore' },
              { id: 'standard', label: 'Standard', icon: 'contrastStandard' },
            ]}
          />
        </OptionRow>
      </div>
    </section>
  );
}

/** The Windows app: how it starts and where its window goes (desktop/src-tauri/src/tray.rs). */
function StartupCard() {
  const bridge = desktop?.prefs;
  // (Also what another PC changed: the options are one for all devices, lib/desktop.ts.)
  const prefs = useSignal(desktopPrefs);

  useEffect(() => {
    bridge?.get().then((p) => desktopPrefs.set(p), () => undefined);
  }, [bridge]);

  if (!bridge) {
    return (
      <section className="set-card panel">
        <h3>Startup &amp; window</h3>
        <p className="dim">Start with Windows, start minimized and a place next to the clock come with the Windows app 1.11. When the app has fetched it, Bento shows Update at the bottom of the window.</p>
      </section>
    );
  }

  const set = (key: keyof DesktopPrefs, on: boolean) => setDesktopPref(key, on);
  const on = (key: keyof DesktopPrefs) => !!prefs?.[key];

  return (
    <section className="set-card panel">
      <h3>Startup &amp; window</h3>
      <p className="dim">How Bento starts, and where its window goes. The same on every PC with the Windows app.</p>
      <div className="set-switches">
        <SwitchRow title="Start with Windows" text="Bento opens by itself when you sign in to Windows." checked={on('autostart')} disabled={!prefs} onChange={(v) => set('autostart', v)} />
        <SwitchRow
          title="Start minimized"
          text="Only when Bento starts with Windows: its window stays out of the way until you open it. When you start Bento yourself, the window always shows."
          checked={on('startMinimized')}
          disabled={!prefs || !on('autostart')}
          onChange={(v) => set('startMinimized', v)}
        />
        <SwitchRow title="Minimize to tray" text="Minimizing puts Bento next to the clock instead of on the taskbar. A click on its icon there brings the window back." checked={on('minimizeToTray')} disabled={!prefs} onChange={(v) => set('minimizeToTray', v)} />
        <SwitchRow
          title="Keep running when closed"
          text="Closing the window keeps Bento next to the clock, so it opens at once the next time. To close it for good, right-click its icon there and pick Quit Bento."
          checked={on('closeToTray')}
          disabled={!prefs}
          onChange={(v) => set('closeToTray', v)}
        />
      </div>
    </section>
  );
}

/** "Check for updates": looks for a newer Bento now (and, in the Windows app, a newer app). */
function CheckUpdates() {
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    const found = await checkForUpdateNow();
    setBusy(false);
    // An update is there: the pop-up at the bottom that offers it moves. No second message.
    if (nudgeUpdate()) return;
    if (found === 'none') toast(desktop ? 'Bento is up to date. If there is a new Windows app, Update shows in a moment.' : 'Bento is up to date.');
    else toast('Bento could not look for updates: no connection.', true);
  };
  return (
    <button className="btn" disabled={busy} onClick={() => void check()}>
      <Icon name="again" size={15} />
      {busy ? 'Checking…' : 'Check for updates'}
    </button>
  );
}

/** How new versions come (lib/updates.ts). */
function UpdateSwitches() {
  const { auto, now } = useSignal(updatePrefs);
  return (
    <div className="set-switches">
      <SwitchRow title="Enable automatic updates" checked={auto} onChange={(on) => setUpdatePrefs({ auto: on })} />
      <SwitchRow title="Receive immediate updates" text="Every version as soon as it is out, not once a week." checked={auto && now} disabled={!auto} onChange={(on) => setUpdatePrefs({ now: on })} />
    </div>
  );
}

type Cat = 'startup' | 'hosting' | 'app' | 'plugins' | 'notifications' | 'look' | 'access' | 'data' | 'about';
const CAT_KEY = 'hq.settings';

export function SettingsView({ mobile, onWhatsNew }: { mobile: boolean; onWhatsNew: () => void }) {
  const who = useSignal(email);
  const [backup, setBackup] = useState<string | null>(null);
  const offer = !desktop && onWindows;
  /** The plugins that are on and tell something at a time (lib/plugins.tsx: notifications). */
  const tells = canNotify && usePlugins().shown.some((p) => p.notifications?.length);
  // The categories of Settings. Each new option goes into the category it belongs to; a new
  // category only when none fits.
  const cats: { id: Cat; label: string; icon: string }[] = [
    ...(desktop ? [{ id: 'startup' as const, label: 'Startup & window', icon: 'power' }] : []),
    // Where the data is, and the person's other devices.
    ...(hosting ? [{ id: 'hosting' as const, label: 'Hosting', icon: 'cloud' }] : []),
    ...(offer ? [{ id: 'app' as const, label: 'Windows app', icon: 'download' }] : []),
    // Each tab of Bento, to turn off and to put in order, with its own settings.
    { id: 'plugins', label: 'Plugins', icon: 'plugin' },
    // What the plugins tell at a time, each under its name (only while one of them has something).
    ...(tells ? [{ id: 'notifications' as const, label: 'Notifications', icon: 'bell' }] : []),
    { id: 'look', label: 'Appearance', icon: 'look' },
    { id: 'access', label: 'Accessibility', icon: 'access' },
    { id: 'data', label: 'Data', icon: 'database' },
    { id: 'about', label: 'About', icon: 'info' },
  ];
  const [picked, setPicked] = useState<Cat | null>(() => localStorage.getItem(CAT_KEY) as Cat | null);
  // Outside the Windows app Settings opens at Plugins (in it: at how it starts).
  const cat = cats.some((c) => c.id === picked) ? picked! : desktop ? cats[0].id : 'plugins';
  const pick = (id: Cat) => {
    localStorage.setItem(CAT_KEY, id);
    setPicked(id);
  };

  useEffect(() => {
    if (cat !== 'data') return;
    api
      .health()
      .then((h) => setBackup(h.lastBackup ? new Date(h.lastBackup.at).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }) : 'not yet'))
      .catch(() => setBackup(null));
  }, [cat]);

  const clearCopy = () =>
    void clearKept().then(() => toast('The copy on this device is gone. Bento makes it again as you use it.'));

  /** The cards of a category come in one after the other (--i, motion.css). */
  const cards = (...list: ReactNode[]) => list.filter(Boolean).map((card, i) => <div key={i} className="set-slot" style={{ '--i': i } as CSSProperties}>{card}</div>);

  return (
    <div className={`setv${mobile ? '' : ' split'}`}>
      {mobile ? (
        // On a phone the categories are their icons, and the open one has its name too, so all of
        // them fit (1.60).
        <div className="seg set-tabs" role="tablist" aria-label="Settings">
          {cats.map((c) => (
            <button key={c.id} role="tab" aria-selected={cat === c.id} aria-label={c.label} className={cat === c.id ? 'active' : ''} onClick={() => pick(c.id)}>
              <Icon name={c.icon} size={18} />
              {cat === c.id && <span>{c.label}</span>}
            </button>
          ))}
        </div>
      ) : (
        <nav className="nav set-nav" aria-label="Settings">
          {cats.map((c) => (
            <button key={c.id} className={`nav-item${cat === c.id ? ' active' : ''}`} aria-current={cat === c.id ? 'page' : undefined} onClick={() => pick(c.id)}>
              <Icon name={c.icon} />
              <span>{c.label}</span>
            </button>
          ))}
        </nav>
      )}

      <div className="setv-in" key={cat}>
        {cat === 'startup' && cards(<StartupCard />)}

        {cat === 'hosting' && <HostingSettings />}

        {cat === 'app' &&
          cards(
            <section className="set-card panel">
              <h3>Bento for Windows</h3>
              <div className="set-row">
                <Logo size={40} boxed />
                <span className="set-text">
                  <b>Get Bento as an app</b>
                  <span className="dim">Its own window, an icon on the desktop and the taskbar, and it updates itself. It can start with Windows and wait next to the clock.</span>
                </span>
                <span className="grow" />
                <a className="btn primary" href={WINDOWS_APP} onClick={dismissDesktopPrompt}>
                  <Icon name="download" size={15} />
                  Download for Windows
                </a>
              </div>
            </section>,
          )}

        {cat === 'plugins' && <PluginsSettings mobile={mobile} />}

        {cat === 'notifications' && <NotificationsSettings />}

        {cat === 'look' && cards(<LookCard />)}

        {cat === 'access' && cards(<AccessCard />)}

        {cat === 'data' &&
          cards(
            <section className="set-card panel">
              <h3>Your data</h3>
              <p className="dim">Bento saves as you work. {isOnPc(who) ? 'Everything is in one folder on your PC, and nowhere else.' : 'Everything is kept on your server.'} A copy is made every night, and the last 30 copies are kept.</p>
              <div className="set-row">
                <span className="dim">Last nightly copy</span>
                <b>{backup ?? '…'}</b>
                <span className="grow" />
                <a className="btn" href="/api/export" download>
                  <Icon name="download" size={15} />
                  Export everything
                </a>
              </div>
            </section>,
            <section className="set-card panel">
              <h3>On this device</h3>
              <p className="dim">To open fast, Bento keeps a copy of the weeks around today, your tags, your calendars and your notes on this device. It shows the copy first and fetches the newest from the server at the same time. The copy can go at any time: nothing is lost, and the next start just takes a little longer.</p>
              <div className="set-row">
                <span className="grow" />
                <button className="btn" onClick={clearCopy}>
                  <Icon name="trash" size={15} />
                  Clear the copy
                </button>
              </div>
            </section>,
          )}

        {cat === 'about' &&
          cards(
            <section className="set-card panel">
              <h3>Version</h3>
              {/* One number, the one of the page. (The version of the Windows app around it reads as
                  a wrong one next to it: it is in the list of apps of Windows.) */}
              <div className="set-row">
                <Logo size={32} boxed />
                <b>Bento {shortVersion(APP_VERSION)}</b>
                {/* The two buttons stay next to each other: in a narrow window they go under the name together. */}
                <span className="set-actions">
                  <CheckUpdates />
                  <button className="btn" onClick={onWhatsNew}>
                    <Icon name="sparkle" size={15} />
                    What's new
                  </button>
                </span>
              </div>
              <UpdateSwitches />
            </section>,
            <section className="set-card panel">
              <h3>Bento</h3>
              {!isOnPc(who) && (
                <div className="set-row">
                  <span className="set-text">
                    <b>Signed in as</b>
                  </span>
                  <span className="dim selectable">{who || '…'}</span>
                </div>
              )}
              <div className="set-row">
                <span className="set-text">
                  <b>Report a problem or an idea</b>
                  <span className="dim">The Issues page of Bento. It needs a GitHub account.</span>
                </span>
                <span className="set-actions">
                  <a className="btn" href={REPORT} target="_blank" rel="noreferrer">
                    Report
                  </a>
                </span>
              </div>
              <div className="set-row">
                <span className="set-text">
                  <b>Source code</b>
                  <span className="dim">{GITHUB.replace('https://', '')}</span>
                </span>
                <span className="set-actions">
                  <a className="btn" href={GITHUB} target="_blank" rel="noreferrer">
                    Open
                  </a>
                </span>
              </div>
              <div className="set-row">
                <span className="set-text">
                  <b>Licence</b>
                </span>
                <a className="set-link" href={LICENCE} target="_blank" rel="noreferrer">
                  MIT
                </a>
              </div>
              <div className="set-row">
                <span className="set-text">
                  <b>Made by</b>
                </span>
                <span className="dim">Angelo Tsiflas</span>
              </div>
            </section>,
          )}
      </div>
    </div>
  );
}
