import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { PagePicture } from '../components/PagePicture';
import { newTabLook, type NewTabLook } from '../lib/look';
import { usePlugins, type Plugin } from '../lib/plugins';
import { useSignal } from '../lib/signal';
import { addBehind } from '../lib/tabs';

/* An empty tab (the Windows app: lib/tabs.ts, EMPTY): the pages to pick from, in the order of the
 * sidebar. How they show is a setting (Settings, Appearance: New tab): an icon and a name, a card
 * with the text of the plugin, or a small drawing of its page. */

const INSIDE: Record<NewTabLook, (p: Plugin) => ReactNode> = {
  icons: (p) => (
    <>
      <span className="newtab-box">
        <Icon name={p.icon} size={28} />
      </span>
      {p.name}
    </>
  ),
  cards: (p) => (
    <>
      <Icon name={p.icon} size={20} />
      <span>
        <b>{p.name}</b>
        <small>{p.text}</small>
      </span>
    </>
  ),
  pages: (p) => (
    <>
      <PagePicture of={p} />
      <span className="newtab-name">
        <Icon name={p.icon} size={15} />
        {p.name}
      </span>
    </>
  ),
};

const STEP: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

/** The arrows go to the next one in that direction, whatever stands how. */
function onArrow(e: KeyboardEvent<HTMLElement>): void {
  const step = STEP[e.key];
  const from = (e.target as HTMLElement).closest('.newtab-tile');
  if (!step || !from || e.ctrlKey || e.altKey || e.metaKey) return;
  e.preventDefault();
  const middle = (el: Element) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  const [x0, y0] = middle(from);
  let next: HTMLElement | null = null;
  let least = Infinity;
  for (const to of e.currentTarget.querySelectorAll<HTMLElement>('.newtab-tile')) {
    const [x, y] = middle(to);
    const along = (x - x0) * step[0] + (y - y0) * step[1];
    const far = along + 2 * (Math.abs((x - x0) * step[1]) + Math.abs((y - y0) * step[0]));
    if (along < 4 || far >= least) continue;
    least = far;
    next = to;
  }
  next?.focus();
}

export function NewTab({ go, onMenu }: { go: (view: string) => void; onMenu: (id: string, at: { x: number; y: number }) => void }) {
  const { shown } = usePlugins();
  const look = useSignal(newTabLook);
  const box = useRef<HTMLDivElement>(null);
  // The keys start at the first page.
  useEffect(() => box.current?.querySelector<HTMLElement>('.newtab-tile')?.focus({ preventScroll: true }), []);
  return (
    <div className={`newtab ${look}`} ref={box} onKeyDown={onArrow}>
      <div className="newtab-in">
        {shown.map((p, i) => (
          <button
            key={p.id}
            className="newtab-tile"
            aria-label={p.name}
            style={{ '--i': i } as CSSProperties}
            onClick={(e) => (e.ctrlKey || e.metaKey ? addBehind(p.id) : go(p.id))}
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => e.button === 1 && addBehind(p.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              onMenu(p.id, { x: e.clientX, y: e.clientY });
            }}
          >
            {INSIDE[look](p)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** How many of them a preview has room for. */
const FIT: Record<NewTabLook, number> = { icons: 10, cards: 6, pages: 6 };

/** A small window with a new tab in it: the tip of a choice in Settings. It is drawn for its size,
 *  with fewer and larger things than the page itself has. */
export function NewTabPreview({ look }: { look: NewTabLook }) {
  const { shown } = usePlugins();
  return (
    <span className="newtab-pre">
      <span className="newtab-pre-bar">
        <i />
        <Icon name="plus" size={9} />
      </span>
      <span className={`newtab-pre-in ${look}`}>
        {shown.slice(0, FIT[look]).map((p) => (
          <span key={p.id}>
            {look === 'icons' && (
              <>
                <span className="newtab-box">
                  <Icon name={p.icon} size={21} />
                </span>
                <em>{p.name}</em>
              </>
            )}
            {look === 'cards' && (
              <>
                <Icon name={p.icon} size={17} />
                <span>
                  <b>{p.name}</b>
                  <i />
                  <i />
                </span>
              </>
            )}
            {look === 'pages' && (
              <>
                <PagePicture of={p} />
                <em>{p.name}</em>
              </>
            )}
          </span>
        ))}
      </span>
    </span>
  );
}
