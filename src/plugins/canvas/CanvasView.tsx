import { useEffect, useLayoutEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { LockPage } from '../../components/PinLock';
import { onBack } from '../../lib/android';
import { keyboardUp, pageAlone } from '../../lib/app';
import type { PageProps } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import './canvas.css';
import type { Session } from './doc';
import { Editor } from './editor';
import { Keys } from './Keys';
import { CanvasList } from './List';
import { CanvasMenu } from './Menu';
import { view } from './prefs';
import { boards, canOpen, closeBoard, lock, lookForNews, nameOf, openSession, readList, save, session, type Board } from './store';
import { Tools, ZoomBar } from './Toolbars';
import { Tray, useTrayLook } from './Tray';
import { Viewport } from './Viewport';

/** How often an open window asks whether another device changed something. */
const NEWS_MS = 20_000;

/** The page of Canvas: the canvases (List.tsx), or the one that is open. */
export function CanvasView({ mobile }: PageProps) {
  const all = useSignal(boards);
  const { open } = useSignal(view);
  const now = useSignal(session);
  useSignal(lock.state);
  const board = open ? all?.find((b) => b.id === open) : undefined;
  const isOpen = canOpen(board);

  useEffect(() => {
    void readList().catch(() => undefined);
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      void lookForNews();
    };
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      void readList().catch(() => undefined);
      void lookForNews();
    };
    const timer = window.setInterval(look, NEWS_MS);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
      // Another tab: the canvas is saved and read again when this one comes back.
      const s = session.value;
      if (!s) return;
      void save(s.id);
      session.set(null);
    };
  }, []);

  useEffect(() => {
    if (board && isOpen) void openSession(board.id);
  }, [board?.id, isOpen]);

  // A locked canvas is on the screen: when it goes, its lock closes as the settings say.
  const id = board?.id;
  const locked = !!board?.locked;
  useEffect(() => {
    if (!locked) return;
    lock.shows(true);
    return () => lock.shows(false);
  }, [id, locked]);

  if (!all) return <div className="cv-list listv" />;
  if (!board) return <CanvasList />;
  if (!isOpen) return <Locked board={board} />;
  if (now?.id !== board.id) return <div className="cv" />;
  return <OpenCanvas key={board.id} session={now} board={board} phone={mobile} />;
}

/** The PIN of a locked canvas. What stands behind it is made up. */
function Locked({ board }: { board: Board }) {
  useEffect(() => onBack(() => (closeBoard(), true)), []);
  return (
    <LockPage
      lock={lock}
      name={nameOf(board)}
      veil={
        <div className="cv-veil" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => (
            <i key={i} />
          ))}
        </div>
      }
    />
  );
}

function OpenCanvas({ session: s, board, phone }: { session: Session; board: Board; phone: boolean }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  useEffect(() => {
    const made = new Editor(s);
    setEditor(made);
    return () => made.destroy();
  }, [s]);
  return <div className="cv">{editor && <Canvas editor={editor} session={s} board={board} phone={phone} />}</div>;
}

function Canvas({ editor, session: s, board, phone }: { editor: Editor; session: Session; board: Board; phone: boolean }) {
  const ready = useSignal(s.ready);
  const help = useSignal(editor.help);
  const full = useSignal(editor.full);
  const editing = useSignal(editor.editing);
  const typing = useSignal(keyboardUp);
  const look = useTrayLook(phone);

  // Where it was looked at last, before the first paint of what is on it.
  useLayoutEffect(() => {
    if (ready) editor.start();
  }, [editor, ready]);

  // The keys are for the canvas while it shows, wherever the focus is (not in a field, a menu or
  // a dialog: editor.ts).
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l' && board.locked && !document.querySelector('.dialog-backdrop')) {
        e.preventDefault();
        lock.lockNow();
        return;
      }
      if (s.ready.value) editor.onKeyDown(e);
    };
    const cut = (e: ClipboardEvent) => editor.onCopy(e, true);
    const copy = (e: ClipboardEvent) => editor.onCopy(e);
    const paste = (e: ClipboardEvent) => s.ready.value && editor.onPaste(e);
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', editor.onKeyUp, true);
    document.addEventListener('copy', copy);
    document.addEventListener('cut', cut);
    document.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', editor.onKeyUp, true);
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', cut);
      document.removeEventListener('paste', paste);
    };
  }, [editor, s, board.locked]);

  // The back button of the phone: what is open or picked on it, then back to the canvases.
  useEffect(() => onBack(() => editor.stepBack() || (closeBoard(), true)), [editor]);

  // Only the canvas (Tab): the rest of Bento steps aside until it is left.
  useEffect(() => {
    pageAlone.set(full);
    return () => pageAlone.set(false);
  }, [full]);

  // On a phone the keyboard covers half of it: what is written in moves over the keyboard.
  useEffect(() => {
    if (!editing || !typing) return;
    const timer = window.setTimeout(() => editor.showEdited(), 60);
    return () => window.clearTimeout(timer);
  }, [editor, editing, typing]);

  return (
    <>
      <Viewport editor={editor} session={s} bar={!phone}>
        {!ready && <div className="cv-wait" data-ui role="status" aria-label="Opening" />}
        <Tray editor={editor} look={look} />
        {phone && full && (
          <button className="icon-btn panel cv-unfull" data-ui aria-label="The rest of Bento" onPointerDown={(e) => e.stopPropagation()} onClick={() => editor.full.set(false)}>
            <Icon name="collapse" size={18} />
          </button>
        )}
        <Tools editor={editor} session={s} phone={phone} />
        {!phone && <ZoomBar editor={editor} />}
      </Viewport>
      <CanvasMenu editor={editor} session={s} />
      {help && <Keys onClose={() => editor.help.set(false)} />}
    </>
  );
}
