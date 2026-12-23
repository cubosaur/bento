import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { RowMenu } from '../components/ItemMenus';
import { InPluginCard, SwitchRow } from '../components/SettingsKit';
import { onBack } from '../lib/android';
import { useMenuAt } from '../lib/app';
import { movePlugin, placePlugin, setPluginOn, usePlugins, type Plugin } from '../lib/plugins';
import { useSignal } from '../lib/signal';
import { setTabDrag, tabDrag } from '../lib/tabDrag';
import { inPage } from '../lib/zoom';

/* Settings, Plugins: the plugins of Bento
 * (lib/plugins.tsx), each with a switch for on and off and a handle for the order of the tabs.
 * On a PC each plugin is a card whose arrow opens its settings inside it. In one column (a
 * phone) the plugins are a list, and a tap on one opens its page: its switch, then its settings
 * there. A plugin that is off has no settings here: they are kept, and come back with it.
 * At the top a switch: the tabs can be dragged in the sidebar too (1.116, lib/tabDrag.ts). */

/** The cards whose settings are open, kept on this device. */
const OPEN_KEY = 'bento.plugins.open';

function readOpen(): Set<string> {
  try {
    const kept = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(kept) ? kept.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function PluginsSettings({ mobile }: { mobile: boolean }) {
  const { list, shown } = usePlugins();
  const byDrag = useSignal(tabDrag);
  /** The cards spring in when the page opens, and not again when their order changes (a card that
   *  moves is put into the page anew, and its entrance would run again: 1.116). */
  const first = useRef(list);
  const settled = first.current === list ? '' : ' settled';
  const isOn = (p: Plugin) => shown.includes(p);
  /** The one plugin that is on stays on. */
  const last = (p: Plugin) => shown.length === 1 && shown[0] === p;

  // ---- the cards that are open (a PC), the page of one plugin (one column)
  const [open, setOpen] = useState(readOpen);
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
    } catch {
      /* not kept: the cards are closed at the next start */
    }
  };
  const [pageId, setPageId] = useState<string | null>(null);
  const page = mobile ? (list.find((p) => p.id === pageId) ?? null) : null;
  // The page of a plugin closes with the back button of the phone and with Escape, as what
  // opens over a page does (lib/android.ts).
  useEffect(() => {
    if (!page) return;
    const offBack = onBack(() => {
      setPageId(null);
      return true;
    });
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('[data-popover], .dialog-backdrop')) return;
      setPageId(null);
    };
    window.addEventListener('keydown', key);
    return () => {
      offBack();
      window.removeEventListener('keydown', key);
    };
  }, [page]);

  // ---- the order, by a drag of the handle: a line shows where the plugin lands
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; top: number } | null>(null);
  const startDrag = (e: ReactPointerEvent, id: string) => {
    const el = box.current;
    if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    const rows = [...el.querySelectorAll<HTMLElement>('[data-plugin]')];
    /** The plugin it lands before (null: last). */
    let before: string | null = id;
    const place = (y: number) => {
      const at = rows.filter((r) => {
        const b = r.getBoundingClientRect();
        return b.top + b.height / 2 < y;
      }).length;
      const ref = rows[at];
      const top = el.getBoundingClientRect().top;
      // (Between two cards the line stands in the middle of the room between them.)
      const half = Math.round((rows.length > 1 ? Math.max(0, rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().bottom) : 0) / 2);
      before = ref?.dataset.plugin ?? null;
      setDrag({ id, top: ref ? Math.max(-2, ref.getBoundingClientRect().top - top - half) : rows[rows.length - 1].getBoundingClientRect().bottom - top + Math.min(half, 4) });
    };
    place(e.clientY);
    const move = (ev: PointerEvent) => place(ev.clientY);
    // The drag listens on the window: it ends when the button is let go anywhere, when the
    // window loses the focus, and with Escape (then nothing moves).
    const end = (ev: Event) => {
      if (ev instanceof KeyboardEvent && ev.key !== 'Escape') return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      window.removeEventListener('keydown', end, true);
      document.body.classList.remove('dragging-plugin');
      setDrag(null);
      if (ev.type === 'pointerup' && before !== id) placePlugin(id, before);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    window.addEventListener('keydown', end, true);
    document.body.classList.add('dragging-plugin');
  };

  // ---- the menu of a plugin (right click, touch and hold): the order without a drag, on and off
  const menu = useMenuAt();
  const asked = useRef<string | null>(null);
  const bind = (id: string) => ({
    ...menu.bind,
    onContextMenu: (e: ReactMouseEvent) => {
      asked.current = id;
      menu.bind.onContextMenu(e);
    },
    onPointerDown: (e: ReactPointerEvent) => {
      asked.current = id;
      menu.bind.onPointerDown(e);
    },
  });
  const menuOf = menu.at ? list.find((p) => p.id === asked.current) : undefined;

  /** A plugin: its handle, its icon, what it is and who made it, its switch. `brief`: in the
   *  list of a phone, where its page says the rest. */
  const row = (p: Plugin, more: { grip?: boolean; brief?: boolean; onOpen?: () => void; end?: ReactNode } = {}) => {
    const on = isOn(p);
    return (
      <div className={`pl-row${on ? '' : ' off'}`} {...bind(p.id)}>
        {more.grip !== false && (
          <span className="pl-grip" aria-hidden="true" title="Drag to put the tabs in order" onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => startDrag(e, p.id)}>
            <Icon name="grip" size={14} />
          </span>
        )}
        <span className="pl-ico">
          <Icon name={p.icon} />
        </span>
        <span className="set-text pl-text" onClick={more.onOpen}>
          <b>{p.name}</b>
          {!more.brief && <span className="dim">{p.text}</span>}
          <span className="pl-by">By {p.author}</span>
        </span>
        <input className="switch" type="checkbox" checked={on} disabled={last(p)} aria-label={`${p.name}: on or off`} onChange={(e) => setPluginOn(p.id, e.target.checked)} />
        {more.end}
      </div>
    );
  };
  const line = drag && <div className="pl-drop" style={{ top: inPage(drag.top) }} />;
  const theMenu = menuOf && menu.at && (
    <RowMenu
      at={menu.at}
      width={176}
      onClose={menu.close}
      choices={[
        { icon: 'up', label: 'Move up', disabled: list[0] === menuOf, onPick: () => movePlugin(menuOf.id, -1) },
        { icon: 'down', label: 'Move down', disabled: list[list.length - 1] === menuOf, onPick: () => movePlugin(menuOf.id, 1) },
        'sep',
        { icon: isOn(menuOf) ? 'close' : 'check', label: isOn(menuOf) ? 'Turn off' : 'Turn on', disabled: last(menuOf), onPick: () => setPluginOn(menuOf.id, !isOn(menuOf)) },
      ]}
    />
  );
  /** The settings of a plugin, each in a slot that comes in after the one before it (motion.css). */
  const settings = (p: Plugin) => (p.settings ?? []).map((Card, n) => <Card key={n} />);

  // One column: the page of one plugin.
  if (page) {
    return (
      <>
        <button className="pl-back" onClick={() => setPageId(null)}>
          <Icon name="left" size={16} />
          Plugins
        </button>
        <section className="set-card panel">{row(page, { grip: false })}</section>
        {isOn(page) &&
          settings(page).map((card, n) => (
            <div key={n} className="set-slot" style={{ '--i': n + 1 } as CSSProperties}>
              {card}
            </div>
          ))}
        {theMenu}
      </>
    );
  }

  const dragCard = (
    <section className="set-card panel pl-alone">
      <SwitchRow title="Drag tabs in the sidebar" text="Hold a tab and drag it to another place." checked={byDrag} onChange={setTabDrag} />
    </section>
  );

  // One column: the list. A tap on a plugin opens its page.
  if (mobile) {
    return (
      <>
        {dragCard}
        <section className="set-card panel">
          <h3>Plugins</h3>
          <div className={`pl-list rows${settled}`} ref={box}>
            {list.map((p) => (
              <div key={p.id} className={`pl-item${drag?.id === p.id ? ' dragging' : ''}`} data-plugin={p.id}>
                {row(p, {
                  brief: true,
                  onOpen: () => setPageId(p.id),
                  end: (
                    <button className="icon-btn pl-go" aria-label={`Open ${p.name}`} onClick={() => setPageId(p.id)}>
                      <Icon name="right" size={16} />
                    </button>
                  ),
                })}
              </div>
            ))}
            {line}
          </div>
          {theMenu}
        </section>
      </>
    );
  }

  // A PC: a card for each plugin; its arrow opens its settings inside it.
  return (
    <>
      {dragCard}
      <div className={`pl-list cards${settled}`} ref={box}>
        {list.map((p, i) => {
          const can = isOn(p) && !!p.settings?.length;
          const shows = can && open.has(p.id);
          return (
            <section key={p.id} className={`set-card panel pl-card set-slot${drag?.id === p.id ? ' dragging' : ''}`} data-plugin={p.id} style={{ '--i': i } as CSSProperties}>
              {row(p, {
                end: can ? (
                  <button className="icon-btn pl-fold" aria-expanded={shows} aria-label={shows ? `Hide the settings of ${p.name}` : `Show the settings of ${p.name}`} title={shows ? 'Hide settings' : 'Settings'} onClick={() => toggle(p.id)}>
                    <Icon name={shows ? 'up' : 'down'} size={16} />
                  </button>
                ) : (
                  <span className="pl-fold" />
                ),
              })}
              {shows && (
                <InPluginCard.Provider value={true}>
                  <div className="pl-body">{settings(p)}</div>
                </InPluginCard.Provider>
              )}
            </section>
          );
        })}
        {line}
        {theMenu}
      </div>
    </>
  );
}
