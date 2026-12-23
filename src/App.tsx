import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Icon } from './components/Icon';
import { CloseWarning, DesktopPrompt, onTitleBarMouseDown, SaveDot, Toasts, UpdatePopup, WhatsNew, WindowButtons } from './components/Panels';
import { ApiError } from './lib/api';
import { android, onBackHome } from './lib/android';
import { widgetBooted } from './lib/widget';
import { keyboardUp, pageAlone, TOUCH_DEVICE, useMedia, useMobile } from './lib/app';
import { bootAgain, bootFromServer, hadCopy } from './lib/boot';
import { desktop } from './lib/desktop';
import { addDays, mondayOf, monthYear, todayIso, weekNumber } from './lib/dates';
import { later, warmParts } from './lib/later';
import { stepTextSize } from './lib/look';
import { plugins, shownPage, Slot, usePlugins, type PageProps } from './lib/plugins';
import { setSidebarPin, sidebarPin } from './lib/sidebar';
import { Signal, toast, useSignal } from './lib/signal';
import { splashDone, splashStep, splashUnderBar } from './lib/splash';
import { startTabDrag, tabBox } from './lib/tabDrag';
import { activeTab, addEmpty, addTabs, EMPTY, hasTabs, newTab, nowSays, patchTab, strip, viewInWindow } from './lib/tabs';
import { redo, redoChoice, undo, undoChoice } from './lib/undo';
import { RowMenu } from './components/ItemMenus';
import { HostDialogs } from './components/HostDialogs';
import { Tabs } from './components/Tabs';
import { NewTab } from './views/NewTab';

const SettingsView = later(() => import('./views/SettingsView').then((m) => m.SettingsView));

/** The page that shows: the id of a plugin (lib/plugins.tsx: each tab is one), or Settings. */
const SETTINGS = 'settings';
/** (For a page whose `byWeek` is no signal.) */
const NEVER = new Signal(false);
/** The lines of the loading screen while the week comes (lib/splash.ts). */
const WEEK_LINES = ['Loading your week…', 'Fetching your tasks…', 'Fetching the weekly notes…', 'Reading your calendar…', 'Almost there…'];

export function App() {
  /** A window of at most 760 px, and one so narrow that its pages stand in one column. */
  const narrow = useMobile();
  const tiny = useMedia('(max-width: 560px)');
  const phone = narrow && TOUCH_DEVICE;
  const mobile = phone || tiny;
  /** A phone on its side: wider than 760 px but low. It has the look of the PC. */
  const low = useMedia('(max-height: 500px)');
  const side = TOUCH_DEVICE && !narrow && low;
  /** A phone has one bar at the top: the menu button, the title of the page and the arrows of
   *  its week. Not in the Windows app on a touch screen: its title bar moves the window and has
   *  its buttons. */
  const bar = phone && !desktop;
  /** On a phone the keyboard is up (app.css: .kb-up). */
  const typing = useSignal(keyboardUp);
  const alone = useSignal(pageAlone);
  /** The sidebar opens over the page and goes away after a pick. Pinned (lib/sidebar.ts) it stands
   *  next to the page, where there is room for both. */
  const pin = useSignal(sidebarPin);
  const canPin = !narrow && !side;
  const pinned = pin && canPin && !alone;
  const [navOpen, setNavOpen] = useState(false);
  /** The tabs: the plugins that are on, in the order of the person (Settings, Plugins). The
   *  first one is home: where Bento starts, and where the back button of a phone ends. */
  const { shown } = usePlugins();
  const home = shown[0]?.id ?? SETTINGS;
  /** The tab that shows (lib/tabs.ts; a browser and the phone have one): its page and its week. */
  const tab = activeTab(useSignal(strip));
  const asked = tab.view;
  /** A new tab: no page yet, but all of them to pick from. */
  const empty = hasTabs && asked === EMPTY;
  /** The plugin whose page shows (null: Settings, or an empty tab). A page that is not there (its
   *  plugin was turned off, here or on another device) is home. */
  const page = empty || asked === SETTINGS ? null : (shown.find((p) => p.id === asked) ?? shown[0] ?? null);
  const view = empty ? EMPTY : (page?.id ?? SETTINGS);
  const [showNews, setShowNews] = useState(false);
  /** Bento knows who is signed in and has the tags: from the copy on this device at once, else
   *  when the server answered (or could not be reached). */
  const [booted, setBooted] = useState(hadCopy);
  /** The page of a week (lib/plugins.tsx: byWeek): its title says which, and the head has the arrows. */
  const weekly = page?.byWeek;
  const weeklyNow = useSignal(weekly instanceof Signal ? weekly : NEVER);
  const byWeek = weekly instanceof Signal ? weeklyNow : !!weekly;
  /** The page of a plugin that the loading screen waits for said that it shows. */
  const pageShows = useSignal(shownPage);
  /** The week of today. A window that stays open (in the tray) sees the week change. */
  const [thisWeek, setThisWeek] = useState(() => mondayOf(todayIso()));
  /** The Monday of the week that shows. (A tab on the week of today stays on it: it keeps none.) */
  const start = tab.start ?? thisWeek;
  const setStart = (week: string) => patchTab({ start: week === mondayOf(todayIso()) ? null : week });
  /** By this many weeks. (Asked of the tab as it is then: the keys and the swipe listen for long.) */
  const stepWeek = (by: number) => setStart(addDays(activeTab().start ?? mondayOf(todayIso()), by * 7));

  const setView = (v: string) => {
    patchTab({ view: v });
    setNavOpen(false);
  };
  /** The same in a tab of its own (the Windows app). */
  const addView = (v: string) => {
    addTabs([newTab(v)]);
    setNavOpen(false);
  };
  const [navMenu, setNavMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  // The back button of the Android app, when nothing is open: from another page to the first
  // tab; there the app goes to the background (lib/android.ts).
  useEffect(
    () =>
      onBackHome(() => {
        if (view === home) return false;
        setView(home);
        return true;
      }),
    [view, home],
  );

  // The sidebar that is open over the page: Escape puts it away.
  useEffect(() => {
    if (pinned) setNavOpen(false);
    if (pinned || !navOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinned, navOpen]);

  useEffect(() => {
    if (hadCopy) splashStep(80, WEEK_LINES, 96);
    bootFromServer()
      .then(() => {
        if (!hadCopy) splashStep(80, WEEK_LINES, 96);
        // In a browser on Windows: is there a Windows app to offer?
      })
      // With a copy on the page, the week says that the server cannot be reached.
      .catch((err) => !hadCopy && toast(`Bento could not start: ${err instanceof ApiError ? err.message : 'no connection'}. Reload the page.`, true))
      .finally(() => {
        setBooted(true);
        widgetBooted();
      });
    // Back in the window after a while: the tags, names and calendars are read again (1.76), as
    // the weeks and events are (a window in the tray lives for days).
    const back = () => document.visibilityState === 'visible' && void bootAgain();
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);

  // A widget on the home screen opened the app (MainActivity.kt) with a word for what it wants
  // ('week', 'add', 'note', 'calendar'): the page of the plugin that has it shows, on the week of
  // today, and that plugin hears the word (lib/plugins.tsx: opens, opened). No plugin that is on
  // has it: the first tab.
  useEffect(() => {
    if (!android) return;
    window.__bentoOpen = (what) => {
      setThisWeek(mondayOf(todayIso()));
      patchTab({ start: null });
      const on = plugins().shown;
      const has = on.find((p) => p.opens?.(what));
      setView((has ?? on[0])?.id ?? SETTINGS);
      has?.opened?.(what);
      return true;
    };
    return () => void delete window.__bentoOpen;
  }, []);

  // Back in the window on another day: a tab that showed the week of today goes to the new one.
  useEffect(() => {
    const back = () => {
      const now = mondayOf(todayIso());
      if (document.visibilityState !== 'visible' || now === thisWeek) return;
      setThisWeek(now);
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [thisWeek]);

  // The loading screen (index.html): under the title bar once the app is on the page, and away
  // when the week is there.
  useEffect(splashUnderBar, []);
  // (A page that waits for its data says when it shows: lib/plugins.tsx, waits.)
  const waits = !!page?.waits && !pageShows;
  useEffect(() => {
    if (!booted || waits) return;
    splashDone();
    // The pages of the other tabs, while nothing else is to do (lib/later.tsx).
    warmParts();
  }, [booted, waits]);

  // The right-click menu of the browser or of the Windows app (Back, Paste, Inspect) never shows,
  // also not in a text field: a right click shows only a menu of Bento, where the thing under
  // the pointer has one (a task: WeekView). Copy and paste stay on the keys.
  // A right click where nothing of Bento has a menu of its own (an empty place of a day, of a
  // page) shows Undo and Redo (1.57). A thing with a menu took the event first
  // (it prevented the default, or useMenuAt marked it); a field has none.
  const [spaceMenu, setSpaceMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const off = (e: MouseEvent) => {
      const taken = e.defaultPrevented || (e as MouseEvent & { bentoMenu?: boolean }).bentoMenu;
      e.preventDefault();
      const target = e.target as HTMLElement | null;
      if (taken || target?.closest?.('input, textarea, select, [contenteditable="true"], [data-popover], .dialog-backdrop')) return;
      setSpaceMenu({ x: e.clientX, y: e.clientY });
    };
    window.addEventListener('contextmenu', off);
    return () => window.removeEventListener('contextmenu', off);
  }, []);

  // Ctrl+Z takes back the last change, Ctrl+Y (or Ctrl+Shift+Z) does it again (1.57, lib/undo.ts).
  // Not in a field (its own undo for its text) and not while a dialog is open. (Until 1.69 also
  // not on the canvas of the weekly notes, which had its own.)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      const back = k === 'z' && !e.shiftKey;
      if (!back && k !== 'y' && !(k === 'z' && e.shiftKey)) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.dialog-backdrop')) return;
      e.preventDefault();
      if (back) undo();
      else redo();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // Ctrl + and Ctrl − make all of Bento larger or smaller, Ctrl 0 brings it back to Standard
  // (1.115, lib/look.ts): everywhere, also in a field and a dialog, and in place of the zoom of
  // the browser. (Ctrl = is Ctrl + on a keyboard where + needs Shift.)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.altKey || !(e.ctrlKey || e.metaKey)) return;
      const step = e.key === '+' || e.key === '=' || e.code === 'NumpadAdd' ? 1 : e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract' ? -1 : e.key === '0' || e.code === 'Numpad0' ? 0 : null;
      if (step === null) return;
      e.preventDefault();
      stepTextSize(step);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  // On a phone a swipe to the side changes the week (1.47): to the left the later one, as a
  // page is turned. Not from the weekly notes, a field, the handle of a task or a menu, and not
  // while a task is dragged.
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = main.current;
    if (!el || !phone || !byWeek) return;
    let from: { x: number; y: number; at: number } | null = null;
    const down = (e: TouchEvent) => {
      const on = e.target as HTMLElement;
      const free = e.touches.length === 1 && !on.closest('.sk-on, .seg, input, textarea, select, [contenteditable="true"], .grip, [data-no-swipe], [data-popover]');
      from = free ? { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp } : null;
    };
    const up = (e: TouchEvent) => {
      const start0 = from;
      from = null;
      const end = e.changedTouches[0];
      if (!start0 || !end || e.timeStamp - start0.at > 600) return;
      const dx = end.clientX - start0.x;
      const dy = end.clientY - start0.y;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2.5) return;
      if (document.body.classList.contains('dragging-item') || document.querySelector('[data-popover], .dialog-backdrop')) return;
      stepWeek(dx < 0 ? 1 : -1);
    };
    const off = () => (from = null);
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchend', up, { passive: true });
    el.addEventListener('touchcancel', off, { passive: true });
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', off);
    };
  }, [phone, byWeek]);

  // Ctrl+← / Ctrl+→ change the week, Ctrl+. jumps to this week (not while typing or in a dialog).
  useEffect(() => {
    if (!byWeek) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('.dialog-backdrop')) return;
      if (e.ctrlKey && e.key === 'ArrowLeft') stepWeek(-1);
      else if (e.ctrlKey && e.key === 'ArrowRight') stepWeek(1);
      else if (e.ctrlKey && e.key === '.') setStart(mondayOf(todayIso()));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [byWeek]);

  /** What the page of a plugin gets. */
  const pageProps: PageProps = { mobile, bar, start, setStart, go: setView };
  const Page = page?.page;
  const Head = page?.head;
  const Lead = page?.lead;
  const Title = page?.title;
  const title = empty ? 'New tab' : (page?.name ?? 'Settings');

  const navItem = (id: string, icon: string, label: string, Mark?: ComponentType) => {
    // A tab is held and dragged to another place (lib/tabDrag.ts); Settings stays at the
    // bottom. The page that shows keeps showing: a window where no tab was opened yet shows the
    // first one, and that may be another one then.
    const place = id === SETTINGS ? undefined : id;
    const stay = () => {
      if (asked !== view) setView(view);
    };
    const tab = (
      <button
        key={id}
        data-tab={Mark ? undefined : place}
        className={`nav-item${view === id ? ' active' : ''}`}
        aria-current={view === id ? 'page' : undefined}
        onPointerDown={place ? (e) => startTabDrag(e, place, stay) : undefined}
        onClick={(e) => (hasTabs && (e.ctrlKey || e.metaKey) ? addView(id) : setView(id))}
        onMouseDown={(e) => hasTabs && e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => hasTabs && e.button === 1 && addView(id)}
        onContextMenu={(e) => {
          if (!hasTabs || !place) return;
          e.preventDefault();
          setNavMenu({ id, x: e.clientX, y: e.clientY });
        }}
      >
        <Icon name={icon} />
        <span>{label}</span>
      </button>
    );
    if (!Mark) return tab;
    // What the plugin shows at the end of its tab (lib/plugins.tsx: mark). It stands over the tab,
    // not in it (a button in a button is none): a mark that is no button lets a click through to
    // the tab, and one that is a button (the open lock of the journal) is its own.
    return (
      <div key={id} data-tab={place} className={`nav-row${view === id ? ' active' : ''}`}>
        {tab}
        <span className="nav-mark">
          <Mark />
        </span>
      </div>
    );
  };

  /** The title of the page: its name, and the week or what else the page says of itself. */
  const words = byWeek ? `${title} · Week ${weekNumber(start)}` : title;
  /** The whole title as words, for the tab once it does not show (lib/tabs.ts). */
  const [says, setSays] = useState(words);
  useEffect(() => {
    if (!hasTabs) return;
    const read = () => {
      const extra = document.querySelector('.tab.on .head-more')?.textContent?.trim();
      const now = extra ? `${words} · ${extra}` : words;
      nowSays(now);
      setSays(now);
    };
    read();
    // (What a page says of itself changes without the frame: the canvas that is open.)
    const el = document.querySelector('.tab.on h1');
    const look = new MutationObserver(read);
    if (el) look.observe(el, { childList: true, subtree: true, characterData: true });
    return () => look.disconnect();
  }, [words, tab.id]);
  const more = (inTab: boolean) =>
    // The dot before it is drawn (app.css: .head-more), so a page can say nothing.
    Title && (
      <span className="head-more">
        <Title {...pageProps} inTab={inTab} />
      </span>
    );
  const open = navOpen && !pinned;
  const menuButton = (
    <button
      className={`icon-btn quiet menu-btn${open ? ' active' : ''}`}
      aria-label="Menu"
      aria-expanded={open || pinned}
      title={pinned ? 'Hide the sidebar' : 'Menu'}
      // (Pinned: the button lets it go.)
      onClick={() => (pinned ? setSidebarPin(false) : setNavOpen(!navOpen))}
    >
      <Icon name="menu" />
    </button>
  );
  const thisWeekButton = byWeek && start !== thisWeek && (
    <button className="icon-btn this-week" aria-label="This week" title="This week (Ctrl+.)" onClick={() => setStart(thisWeek)}>
      <Icon name="today" />
    </button>
  );
  const arrows = byWeek && (
    <div className="week-nav">
      <button className="icon-btn" aria-label="Earlier week" title="Earlier week (Ctrl+←)" onClick={() => setStart(addDays(start, -7))}>
        <Icon name="left" />
      </button>
      <button className="icon-btn" aria-label="Later week" title="Later week (Ctrl+→)" onClick={() => setStart(addDays(start, 7))}>
        <Icon name="right" />
      </button>
    </div>
  );
  /** The page has its own first line, with room for the arrows at its right. */
  const ownLine = !!page?.ownLine && !mobile;

  return (
    <div className={`app${mobile ? ' is-mobile' : ''}${bar ? ' has-bar' : ''}${typing ? ' kb-up' : ''}${alone ? ' page-alone' : ''}`}>
      {bar ? (
        // Both sides are as wide as each other, so the title stands in the middle, always at the
        // same place.
        <header className="phone-bar">
          <span className="phone-bar-side">
            {menuButton}
            {Lead && <Lead {...pageProps} />}
            {thisWeekButton}
          </span>
          <h1>
            {words}
            {more(false)}
          </h1>
          <span className="phone-bar-side end">
            {/* The buttons of the page itself (lib/plugins.tsx: head). */}
            {Head && <Head {...pageProps} />}
            {arrows}
          </span>
        </header>
      ) : (
        <div
          className={`titlebar${desktop ? ' desktop' : ''}`}
          onMouseDown={(e) => {
            // (The middle button does not scroll here.)
            if (e.button === 1) e.preventDefault();
            onTitleBarMouseDown(e);
          }}
          // A middle click where nothing is opens a tab; on a tab it closes that one (Tabs.tsx).
          onAuxClick={(e) => hasTabs && e.button === 1 && !(e.target as HTMLElement).closest('.tab, button, a') && addEmpty()}
        >
          {menuButton}
          {/* The page that shows says its name here, so it has no heading of its own. */}
          {hasTabs ? (
            <Tabs
              says={says}
              now={
                <>
                  {words}
                  {more(true)}
                </>
              }
            />
          ) : (
            <h1 className={`win-tab${desktop ? '' : ' plain'}`}>
              <Icon name={page?.icon ?? 'gear'} size={15} />
              <span>
                {words}
                {more(true)}
              </span>
            </h1>
          )}
          <span className="grow" />
          {/* What plugins show in the title bar (none does now). */}
          <Slot name="titlebar" go={setView} />
          <WindowButtons />
        </div>
      )}

      <div className="shell">
        {!pinned && <div className={`drawer-back${open ? ' open' : ''}`} onPointerDown={() => setNavOpen(false)} />}
        <aside className={`sidebar${pinned ? '' : ' over'}${open ? ' open' : ''}${TOUCH_DEVICE ? ' touch' : ''}`}>
          <nav className="nav" aria-label="Main" ref={tabBox}>
            {shown.map((p) => navItem(p.id, p.icon, p.name, p.mark))}
          </nav>
          {/* Settings, the save dot and the pin. */}
          <div className="sidebar-foot">
            {navItem(SETTINGS, 'gear', 'Settings')}
            <SaveDot />
            {canPin && !alone && (
              <button className={`icon-btn quiet pin-btn${pinned ? ' active' : ''}`} aria-label="Keep sidebar pinned" aria-pressed={pinned} title={pinned ? 'Unpin sidebar' : 'Keep sidebar pinned'} onClick={() => setSidebarPin(!pinned)}>
                <Icon name="pin" size={16} />
              </button>
            )}
          </div>
        </aside>

        <main className="main" ref={main}>
          {/* The first line of a page that goes by the week or the month, or has buttons: the
              month (or what the page puts there), and at the right end the buttons and the arrows,
              at the same place on every page. A page without any has no line (app.css). */}
          {!bar && (
            <header className={`page-line${ownLine ? ' own' : ''}`}>
              {!ownLine && (
                <span className="page-line-lead">
                  {Lead ? (
                    <Lead {...pageProps} />
                  ) : byWeek ? (
                    <span className="month">{monthYear(start)}</span>
                  ) : (
                    Title && (
                      <span className="month">
                        <Title {...pageProps} inTab />
                      </span>
                    )
                  )}
                </span>
              )}
              <span className="page-line-end">
                {Head && <Head {...pageProps} />}
                {thisWeekButton}
                {arrows}
              </span>
            </header>
          )}

          {/* The page of the plugin whose tab is open, Settings, or the pages to pick from. */}
          {empty ? <NewTab key={tab.id} go={setView} onMenu={(id, at) => setNavMenu({ id, ...at })} /> : Page ? <Page key={`${tab.id}:${view}`} {...pageProps} /> : <SettingsView mobile={mobile} onWhatsNew={() => setShowNews(true)} />}
        </main>
      </div>

      <Toasts />
      <UpdatePopup />
      {!narrow && <DesktopPrompt />}
      {showNews && <WhatsNew onClose={() => setShowNews(false)} />}
      {/* The dialogs of plugins that any page can ask for. */}
      <Slot name="overlay" />
      <HostDialogs />
      {spaceMenu && <RowMenu at={spaceMenu} width={200} onClose={() => setSpaceMenu(null)} choices={[undoChoice(), redoChoice()]} />}
      {navMenu && (
        <RowMenu
          at={navMenu}
          width={200}
          onClose={() => setNavMenu(null)}
          choices={[
            { icon: 'plus', label: 'Open in new tab', key: 'Ctrl+click', onPick: () => addView(navMenu.id) },
            {
              icon: 'front',
              label: 'Open in new window',
              onPick: () => {
                setNavOpen(false);
                viewInWindow(navMenu.id);
              },
            },
          ]}
        />
      )}
      <CloseWarning />
    </div>
  );
}
