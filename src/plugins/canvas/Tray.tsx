import { useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { RowMenu } from '../../components/ItemMenus';
import { TOUCH_DEVICE, useMenuAt } from '../../lib/app';
import { Signal, toast, useSignal } from '../../lib/signal';
import { undoChoice } from '../../lib/undo';
import type { Editor } from './editor';
import { imageFiles, linksIn, storeImage } from './images';
import { thumbUrl } from './media';
import { nameOfUrl, shortUrl } from './model';
import { prefs, setView, view } from './prefs';
import { addToTray, fromElsewhere, takeFromTray, tray, type TrayItem } from './store';

/* The tray: what has no place yet. One for all canvases and all devices ("Add to Bento Tray" on
 * the phone puts pictures, texts and links into it). A drag or a click brings a thing onto the
 * canvas that is open; then it is out of the tray. It shows inside a canvas only.
 *
 * On a PC it stands at the right, and can be put small (a button with the number). With the
 * choice "Only for things from another device" (Settings) it is away until such a thing comes;
 * what was put there on this PC keeps the small button, so nothing is out of reach. A phone has
 * no room to give away: there it is small, and only while something is in it. */

export type TrayLook = 'open' | 'small' | 'none';

/** Opened by hand although the choice keeps it away. */
const peek = new Signal(false);

export function useTrayLook(phone: boolean): TrayLook {
  const items = useSignal(tray);
  const small = useSignal(view).traySmall;
  const shows = useSignal(prefs).tray;
  const peeks = useSignal(peek);
  if (phone) return items.length ? (small ? 'small' : 'open') : 'none';
  if (shows === 'shared' && !fromElsewhere(items)) return items.length ? (peeks ? 'open' : 'small') : 'none';
  return small ? 'small' : 'open';
}

function putSmall(small: boolean): void {
  setView({ traySmall: small });
  peek.set(!small);
}

const FAR = 6;

export function Tray({ editor, look }: { editor: Editor; look: TrayLook }) {
  const items = useSignal(tray);
  const [over, setOver] = useState(false);
  /** Pictures that are on their way into it. */
  const [coming, setComing] = useState(0);
  const menu = useMenuAt();
  const menuFor = useRef<string | null>(null);
  const dragged = useRef(false);
  if (look === 'none') return null;

  /** Files, texts and addresses dropped on it. (A thing of the canvas goes in by its menu.) */
  const drop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const files = imageFiles(e.dataTransfer.files);
    const links = files.length ? [] : linksIn(e.dataTransfer);
    const text = files.length || links.length ? '' : e.dataTransfer.getData('text/plain').trim();
    if (links.length) return addToTray(links.map((l) => ({ kind: 'link' as const, url: l.url, title: l.title || nameOfUrl(l.url) })));
    if (text) return addToTray([{ kind: 'text', text: text.slice(0, 5000) }]);
    for (const f of files) {
      setComing((n) => n + 1);
      try {
        addToTray([{ kind: 'image', ...(await storeImage(f)) }]);
      } catch (err) {
        toast(`${f.name || 'The picture'}: ${(err as Error).message}.`, true);
      } finally {
        setComing((n) => n - 1);
      }
    }
  };
  const dropBind = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!over) setOver(true);
    },
    onDragLeave: (e: React.DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false),
    onDrop: (e: React.DragEvent) => void drop(e),
  };

  if (look === 'small')
    return (
      <button className={`cv-tray-small panel${over ? ' over' : ''}`} data-ui aria-label={`Tray, ${items.length}`} title={items.length ? `Tray: ${items.length}` : 'Tray'} onPointerDown={(e) => e.stopPropagation()} onClick={() => putSmall(false)} {...dropBind}>
        <Icon name="tray" size={18} />
        {items.length > 0 && <b>{items.length}</b>}
      </button>
    );

  /** A press on a thing: moved off, it is on the canvas and follows the pointer; else a click. */
  const press = (e: React.PointerEvent, item: TrayItem) => {
    if (e.button !== 0) return;
    const { clientX: x0, clientY: y0, pointerId } = e;
    dragged.current = false;
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < FAR) return;
      // It comes onto the canvas once the pointer is off the tray, so that the tray can be
      // scrolled and a small slip places nothing.
      const at = document.elementFromPoint(ev.clientX, ev.clientY);
      dragged.current = true;
      if (at?.closest('.cv-tray') || !at?.closest('.cv-root')) return;
      end();
      menu.close();
      editor.placeAndMove(item, ev);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const asked = menu.at ? items.find((t) => t.id === menuFor.current) : undefined;
  return (
    <aside className={`cv-tray panel${over ? ' over' : ''}`} data-ui aria-label="Tray" onPointerDown={(e) => e.stopPropagation()} {...dropBind}>
      <header>
        <h3 className="cv-tray-h">Tray</h3>
        <button className="icon-btn" aria-label="Minimize the tray" title="Minimize the tray" onClick={() => putSmall(true)}>
          <Icon name="minus" size={15} />
        </button>
      </header>
      <div className="cv-tray-list">
        {coming > 0 && <span className="cv-tray-wait" role="status" aria-label="Adding" />}
        {items.map((t) => (
          <button
            key={t.id}
            className={`cv-tray-it ${t.kind}`}
            title={TOUCH_DEVICE ? undefined : 'Drag it onto the canvas, or click'}
            {...menu.bind}
            onContextMenu={(e) => {
              menuFor.current = t.id;
              menu.bind.onContextMenu(e);
            }}
            onPointerDown={(e) => {
              menuFor.current = t.id;
              menu.bind.onPointerDown(e);
              press(e, t);
            }}
            onClick={() => !dragged.current && editor.place([t])}
          >
            {t.kind === 'image' ? (
              <img src={thumbUrl(t.asset)} alt="" draggable={false} style={{ aspectRatio: `${t.w} / ${t.h}` }} />
            ) : t.kind === 'link' ? (
              <>
                <Icon name="link" size={14} />
                <span>
                  <b>{t.title || nameOfUrl(t.url)}</b>
                  <small>{shortUrl(t.url)}</small>
                </span>
              </>
            ) : (
              <span>{t.text}</span>
            )}
          </button>
        ))}
        {!items.length && !coming && <p>Empty</p>}
      </div>
      {menu.at && asked && (
        <RowMenu
          at={menu.at}
          onClose={menu.close}
          choices={[
            undoChoice(),
            'sep',
            { icon: 'plus', label: 'Place on the canvas', onPick: () => void editor.place([asked]) },
            items.length > 1 && { icon: 'plus', label: `Place all ${items.length}`, onPick: () => void editor.place([...items]) },
            'sep',
            { icon: 'trash', label: 'Delete', danger: true, onPick: () => takeFromTray([asked]) },
            items.length > 1 && { icon: 'trash', label: 'Empty the tray', danger: true, onPick: () => takeFromTray([...items], 'empty the tray') },
          ]}
        />
      )}
    </aside>
  );
}
