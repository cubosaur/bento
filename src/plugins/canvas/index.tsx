import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { RowMenu } from '../../components/ItemMenus';
import { PinDialogs } from '../../components/PinLock';
import { android } from '../../lib/android';
import { useMenuAt } from '../../lib/app';
import { later } from '../../lib/later';
import type { PageProps, Plugin } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import { useTags } from '../../lib/tags';
import { BoardLock, boardChoices, NameField, NewGroupDialog } from './boards';
import { Picture } from './picture';
import { view } from './prefs';
import { DataCard, LockCard, TrayCard } from './settings';
import { boards, canOpen, changeBoard, closeBoard, lock, NAME, nameOf, openBoard, readState } from './store';

const CanvasView = later(() => import('./CanvasView').then((m) => m.CanvasView));

/** The canvas that is open; undefined on the page of the canvases. */
function useOpen() {
  const { open } = useSignal(view);
  const all = useSignal(boards);
  useSignal(lock.state);
  return open ? all?.find((b) => b.id === open) : undefined;
}

/** The canvas that is open, with its lock: a button that opens its menu. */
function CanvasName() {
  const board = useOpen();
  const tags = useTags();
  const [at, setAt] = useState<HTMLElement | null>(null);
  const menu = useMenuAt();
  const [renaming, setRenaming] = useState(false);
  if (!board) return null;
  if (renaming)
    return (
      <NameField
        value={board.name}
        label="Name of the canvas"
        empty
        onDone={(name) => {
          setRenaming(false);
          if (name !== null) changeBoard(board.id, { name });
        }}
      />
    );
  const choices = () => boardChoices([board], tags, { page: false, onRename: () => setRenaming(true) });
  return (
    <>
      <button className={`cv-title${at ? ' open' : ''}`} aria-haspopup="menu" aria-expanded={!!at} onClick={(e) => setAt(at ? null : e.currentTarget)} {...menu.bind}>
        <span>{nameOf(board)}</span>
        <BoardLock board={board} size={15} />
        <Icon name="down" size={13} />
      </button>
      {at && <RowMenu anchor={at} width={236} onClose={() => setAt(null)} choices={choices()} />}
      {menu.at && <RowMenu at={menu.at} width={236} onClose={menu.close} choices={choices()} />}
    </>
  );
}

/** After the name of the page: the canvas that is open. */
function CanvasTitle({ inTab }: { inTab: boolean }) {
  const board = useOpen();
  if (!inTab) return <CanvasName />;
  return board ? (
    <>
      {nameOf(board)}
      <BoardLock board={board} size={12} />
    </>
  ) : null;
}

/** At the left: back to the canvases, and the name of the one that is open (on a phone it is in
 *  the title). */
function CanvasLead({ bar }: PageProps) {
  const board = useOpen();
  if (!board) return null;
  if (bar)
    return (
      <button className="icon-btn" aria-label="All canvases" onClick={closeBoard}>
        <Icon name="left" />
      </button>
    );
  return (
    <>
      <button className="btn cv-back" onClick={closeBoard}>
        <Icon name="left" size={14} />
        All canvases
      </button>
      <CanvasName />
    </>
  );
}

/** At the right: Lock now, while a canvas with a lock is open. */
function CanvasHead() {
  const board = useOpen();
  if (!board?.locked || !canOpen(board)) return null;
  return (
    <button className="icon-btn" aria-label="Lock now" title="Lock now (Ctrl+L)" onClick={lock.lockNow}>
      <Icon name="lock" />
    </button>
  );
}

/** At the end of the tab: while the PIN was given, a button that locks the canvases again. (A
 *  closed lock shows at the canvases that have one, not here: the tab itself is not locked.) */
function CanvasMark() {
  const state = useSignal(lock.state);
  const all = useSignal(boards);
  if (!state.pin || !state.open || !all?.some((b) => b.locked)) return null;
  return (
    <button className="icon-btn nav-lock" aria-label="Lock the canvases" title="Lock the canvases" onClick={lock.lockNow}>
      <Icon name="unlock" size={14} />
    </button>
  );
}

/* Canvas: open spaces for pictures, notes, sketches and links, one for each project.
 * What is on one is read when it is opened. A canvas can be locked with a PIN. */

const canvas: Plugin = {
  id: 'canvas',
  name: NAME,
  icon: 'shapes',
  text: 'Canvases for pictures, notes, sketches and links.',
  author: 'Angelo Tsiflas',
  page: CanvasView,
  picture: Picture,
  place: { get: () => view.value.open, set: (id) => (typeof id === 'string' ? openBoard(id) : closeBoard()) },
  title: CanvasTitle,
  lead: CanvasLead,
  head: CanvasHead,
  mark: CanvasMark,
  settings: [TrayCard, LockCard, DataCard],
  adds: {
    overlay: () => (
      <>
        <NewGroupDialog />
        <PinDialogs lock={lock} />
      </>
    ),
  },
  start: () => {
    void readState().catch(() => undefined);
    // Forgot PIN, and the person is back from the new sign-in: the new PIN.
    if (lock.resetAsked()) lock.flow.set({ kind: 'set', reset: true });
    // "Add to Bento Tray" in the share sheet of the phone comes and goes with the plugin (an app
    // before it does nothing with this).
    const share = (on: boolean) => void android?.widget?.('tray', on ? 'on' : 'off').catch(() => undefined);
    share(true);
    const unwatch = lock.watch();
    return () => {
      unwatch();
      share(false);
    };
  },
};

export default canvas;
