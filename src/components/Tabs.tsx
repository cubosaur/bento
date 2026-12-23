import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { pluginOf } from '../lib/plugins';
import { useSignal } from '../lib/signal';
import { startTabMove } from '../lib/tabMove';
import { addEmpty, closeTab, duplicateTab, EMPTY, reopen, showTab, slotIs, stepTab, strip, tabOver, tabToWindow, titleOf } from '../lib/tabs';
import { inPage } from '../lib/zoom';
import { Icon } from './Icon';
import { RowMenu } from './ItemMenus';

/* The tabs of a window (the Windows app: lib/tabs.ts), in its title bar. A tab has the full title of
 * its page. When a tab would show three letters of it or fewer, all tabs of the window are their
 * icons, one tab alone too; when not even those fit, the strip scrolls. */

/** A tab narrower than this has room for its icon, its cross and three letters. */
const LETTERS = 106;
/** This much of the title bar stays free, to move the window by. */
const FREE = 40;
const GAP = 2;

const iconOf = (view: string) => (view === EMPTY ? 'apps' : view === 'settings' ? 'gear' : (pluginOf(view)?.icon ?? 'gear'));

export function Tabs({ now, says }: { now: ReactNode; says: string }) {
  const { tabs, active } = useSignal(strip);
  const over = useSignal(tabOver);
  const box = useRef<HTMLDivElement>(null);
  const [mini, setMini] = useState(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  // How much room a tab has (measured without the tabs, so it does not go back and forth).
  const fit = useRef(() => {});
  fit.current = () => {
    const el = box.current;
    const bar = el?.parentElement;
    if (!el || !bar) return;
    let used = FREE + parseFloat(getComputedStyle(bar).paddingLeft) + 6 * (bar.children.length - 1) + 5;
    for (const c of bar.children) if (c !== el && !c.classList.contains('grow')) used += (c as HTMLElement).offsetWidth;
    setMini((bar.clientWidth - used - GAP * (tabs.length - 1)) / tabs.length < LETTERS);
  };
  useLayoutEffect(() => fit.current(), [tabs.length]);
  useEffect(() => {
    const bar = box.current?.parentElement;
    if (!bar) return;
    const look = new ResizeObserver(() => fit.current());
    look.observe(bar);
    return () => look.disconnect();
  }, []);
  // The tab that shows is always in view.
  useLayoutEffect(() => {
    box.current?.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, mini, tabs.length]);

  // Where a tab that is let go here lands: before the first one whose middle is right of it.
  const rects = () => [...(box.current?.querySelectorAll('.tab') ?? [])].map((t) => t.getBoundingClientRect());
  const slotAt = (x: number) => {
    const i = rects().findIndex((r) => x < r.left + r.width / 2);
    return i < 0 ? tabs.length : i;
  };
  useEffect(() => slotIs(slotAt));
  let mark: number | null = null;
  if (over !== null && box.current) {
    const r = rects();
    const at = slotAt(over);
    const x = at < r.length ? r[at].left - 1 : (r[r.length - 1]?.right ?? 0) + 1;
    mark = inPage(x - box.current.getBoundingClientRect().left) + box.current.scrollLeft;
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      if (k === 't' && e.shiftKey) void reopen();
      else if (k === 't') addEmpty();
      else if (k === 'w' && !e.shiftKey) closeTab(strip.value.active);
      else if (k === 'tab') stepTab(e.shiftKey ? -1 : 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  const middle = (e: ReactMouseEvent) => e.button === 1 && e.preventDefault();
  return (
    <>
      <div className={`strip${mini ? ' mini' : ''}`} role="tablist" aria-label="Tabs" ref={box} onWheel={(e) => mini && (box.current!.scrollLeft += e.deltaY || e.deltaX)}>
        {tabs.map((t) => {
          const on = t.id === active;
          const title = on ? says : titleOf(t);
          return (
            <div
              key={t.id}
              className={`tab${on ? ' on' : ''}`}
              role="tab"
              aria-selected={on}
              aria-label={title}
              // (A name that shows needs no tip.)
              title={mini ? title : undefined}
              onPointerDown={(e) => {
                if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
                showTab(t.id);
                startTabMove(e, t.id, title);
              }}
              // (One tab alone moves the window, as the free part of the title bar does.)
              onMouseDown={(e) => (middle(e), tabs.length > 1 && e.stopPropagation())}
              onAuxClick={(e) => e.button === 1 && closeTab(t.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ id: t.id, x: e.clientX, y: e.clientY });
              }}
            >
              <Icon name={iconOf(t.view)} size={15} />
              {on ? <h1>{now}</h1> : <span>{title}</span>}
              <button className="icon-btn quiet" aria-label={`Close ${title}`} title="Close tab (Ctrl+W)" onClick={() => closeTab(t.id)}>
                <Icon name="close" size={12} />
              </button>
            </div>
          );
        })}
        {mark !== null && <i className="tab-mark" style={{ left: mark }} />}
      </div>
      <button className="icon-btn quiet tab-plus" aria-label="New tab" title="New tab (Ctrl+T)" onClick={addEmpty}>
        <Icon name="plus" size={15} />
      </button>
      {menu && (
        <RowMenu
          at={menu}
          width={200}
          onClose={() => setMenu(null)}
          choices={[
            { icon: 'copy', label: 'Duplicate tab', onPick: () => duplicateTab(menu.id) },
            tabs.length > 1 && { icon: 'front', label: 'Move to new window', onPick: () => void tabToWindow(menu.id) },
            'sep',
            { icon: 'close', label: 'Close tab', key: 'Ctrl+W', onPick: () => closeTab(menu.id) },
          ]}
        />
      )}
    </>
  );
}
