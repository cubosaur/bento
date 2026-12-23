import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { plainToHtml } from './canvas/richtext';
import { Icon } from '../../components/Icon';
import { RowMenu } from '../../components/ItemMenus';
import { Sketch } from './Sketch';
import { mediaUrl, newId } from '../../lib/api';
import { keyboardUp, TOUCH_DEVICE, useMenuAt } from '../../lib/app';
import { foldCards, toggleCardFold, useFoldedCards } from './cardFold';
import { localUrls } from './images';
import { usePicked } from '../../lib/marquee';
import { asAddress, autoPoint, caretAtOffset, caretOffset, caretTo, highlight, openLink, shift } from './richEdit';
import { toast, useSignal } from '../../lib/signal';
import { TAG_COLORS } from '../../lib/tags';
import { remember, undoChoice } from '../../lib/undo';
import { setWeekNotes } from './useWeek';
import { mondayOf, todayIso } from '../../lib/dates';
import { TINTS, cleanHtml, isEmptyText, moveCard, parseNotes, serializeNotes, takeNewNote, tidy, withCard, type Block, type Card, type Notes, type SketchBlock } from './weekNotes';
import { inPage, zoom } from '../../lib/zoom';

/* The weekly notes (1.69): a card for each
 * person or thing, as the cards of the meeting notes: a title, a tag, and a small page to write
 * on. A line is text; "- " at its start (or Tab) makes it a point, and Tab puts a point inside the
 * one above (Shift+Tab: out again). Selected words get a bar: bold, italic, strike, a highlight,
 * a link. Text only since 1.81: no pictures and no sketches are added (those of
 * before still show). No to-dos and no quotes: only text and points.
 *
 * Every change is saved as the notes of the week were (useWeek: editPage). Each step of the
 * person is a step of Undo: the text and the title of a card once their field is left, a tag, a
 * move, a delete. */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Tell a text field that its text changed (after a change made here, not by typing). */
const changed = (root: HTMLElement) => root.dispatchEvent(new Event('input', { bubbles: true }));
/** A card with nothing in it: not kept (a New note that was left as it was). */
const emptyCard = (c: Card) => !c.title.trim() && !c.tint && c.blocks.every((b) => b.type === 'text' && isEmptyText(b.html));

/** The last press of a pointer on the page. A card that loses the caret to no other field (the
 *  back button of the phone, Escape, a click on a place that takes no focus) asks where that press
 *  was: inside the card or one of its menus, the card was not left. */
let lastPress: { at: number; target: Element | null } = { at: 0, target: null };
document.addEventListener('pointerdown', (e) => { lastPress = { at: performance.now(), target: e.target instanceof Element ? e.target : null }; }, true);
/** Whether a blur of a card with no next field leaves it (with
 *  only a next field,  an empty New note stayed after the back button, as the New note widget
 *  opens it, and after a click on the empty page). A window that lost the focus does not. */
const leftByNothing = (card: HTMLElement) => {
  if (!document.hasFocus()) return false;
  const pressed = performance.now() - lastPress.at < 1000 ? lastPress.target : null;
  return !(pressed && (card.contains(pressed) || pressed.closest('[data-popover]')));
};

// ------------------------------------------------------------------ the text of a card

/** The placeholder of a text shows only while the field is blank (`.wn-text.empty`): no letter,
 *  no point and one line. "- " at the start makes an empty point: the placeholder then stood over
 *  its dot until the first letter (1.73); a second empty line is a start too. */
const showPlaceholder = (el: HTMLElement) =>
  el.classList.toggle('empty', !(el.textContent ?? '').replace(/ /g, ' ').trim() && !el.querySelector('li') && el.children.length <= 1);

/** Counts the notes that came from outside (another device, Undo): a text field takes them also
 *  while it has the caret. */
const OutsideNotes = createContext(0);

function NoteText({ blockId, html, placeholder, onText, onBlurText }: { blockId: string; html: string; placeholder?: string; onText: (html: string) => void; onBlurText: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  /** The field had the caret when the pointer went down on it (a tap on a link then opens it). */
  const had = useRef(false);

  // The text from outside (loaded, another device, Undo): written into the field. What was
  // typed here is in the field already, and the caret stays where it is. Notes from outside are
  // written in also while the field has the caret, at the same place in the text (until 1.76 the
  // field kept its old text then, and the next key saved it over the notes of the other device).
  const outside = useContext(OutsideNotes);
  const seenOutside = useRef(outside);
  useLayoutEffect(() => {
    const el = ref.current!;
    const fromOutside = outside !== seenOutside.current;
    seenOutside.current = outside;
    const focused = document.activeElement === el;
    if ((!focused || fromOutside) && (!el.innerHTML || cleanHtml(el.innerHTML) !== html)) {
      const at = focused ? caretOffset(el) : null;
      el.innerHTML = html || '<div><br></div>';
      if (at !== null) caretAtOffset(el, at);
    }
    showPlaceholder(el);
  }, [html, outside]);

  return (
    <div
      ref={ref}
      // The placeholder ("Notes") follows the text in the field itself (`empty`, set by
      // showPlaceholder), not the text kept: it goes with the first letter, also while a word is
      // still being composed (an accent, the keyboard of a phone), and also when the notes kept
      // were put back from outside while the field was being written in (1.72).
      className="wn-text"
      onCompositionStart={(e) => e.currentTarget.classList.remove('empty')}
      onCompositionEnd={(e) => showPlaceholder(e.currentTarget)}
      data-block={blockId}
      data-ph={placeholder}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label="Notes"
      spellCheck
      onInput={(e) => {
        const el = e.currentTarget;
        const ne = e.nativeEvent as InputEvent;
        // (A keyboard of a phone may send a word and its space at once.)
        if (ne.inputType?.startsWith('insert') && ne.data?.endsWith(' ')) autoPoint(el);
        showPlaceholder(el);
        onText(cleanHtml(el.innerHTML));
      }}
      onKeyDown={(e) => {
        const el = e.currentTarget;
        const mod = e.ctrlKey || e.metaKey;
        if (e.key === 'Tab' && !mod && !e.altKey) {
          e.preventDefault();
          shift(el, e.shiftKey);
        } else if (e.key === 'Escape') el.blur();
        else if (mod && !e.altKey && e.key.toLowerCase() === 'u') e.preventDefault();
        else if (mod && e.shiftKey && e.key.toLowerCase() === 'x') {
          e.preventDefault();
          document.execCommand('strikeThrough');
        }
      }}
      onPaste={(e) => {
        // Text only (1.81): a picture is not pasted, and the browser does not put
        // one in either.
        const text = e.clipboardData.getData('text/plain');
        e.preventDefault();
        if (!text) {
          if (e.clipboardData.files.length) toast('The weekly notes are text only.');
          return;
        }
        const url = asAddress(text);
        const s = window.getSelection();
        if (url && s && !s.isCollapsed) document.execCommand('createLink', false, url);
        else if (url) document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(text.trim())}</a>&nbsp;`);
        else if (!/\r?\n/.test(text)) document.execCommand('insertText', false, text);
        else document.execCommand('insertHTML', false, cleanHtml(plainToHtml(text.slice(0, 50_000))));
      }}
      onPointerDown={(e) => {
        had.current = document.activeElement === e.currentTarget;
        // A tap on a link of a text that is not being written in opens it (no keyboard first).
        if (TOUCH_DEVICE && !had.current && (e.target as HTMLElement).closest('a')) e.preventDefault();
      }}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest('a');
        if (!a || !(e.ctrlKey || e.metaKey || (TOUCH_DEVICE && !had.current))) return;
        e.preventDefault();
        openLink(a.href);
      }}
      // A text field has no right-click menu (App.tsx), also not the one of its card. (Unless its
      // card is picked with others: the menu is then for all of them, wherever it opens.)
      onContextMenu={(e) => {
        if (e.currentTarget.closest('.wn-card.picked') && document.querySelectorAll('.wn-card.picked').length > 1) return;
        (e.nativeEvent as MouseEvent & { bentoMenu?: boolean }).bentoMenu = true;
        e.preventDefault();
      }}
      onBlur={onBlurText}
    />
  );
}

// ------------------------------------------------------------------ pictures and sketches

/* The weekly notes are text only: no picture or sketch is
 * added any more, and a sketch gets no pen. Those of before still show, and their menu deletes
 * them (nothing of the notes is deleted by itself). */

function Picture({ block, onDelete }: { block: Extract<Block, { type: 'image' }>; onDelete: () => void }) {
  const menu = useMenuAt();
  return (
    <figure className="wn-pic" {...menu.bind}>
      <img src={localUrls.get(block.asset) ?? mediaUrl(block.asset)} width={block.nw} height={block.nh} alt="" draggable={false} />
      {menu.at && <RowMenu at={menu.at} onClose={menu.close} choices={[undoChoice(), 'sep', { icon: 'trash', label: 'Delete picture', danger: true, onPick: onDelete }]} />}
    </figure>
  );
}

const nothing = () => {};

function SketchBox({ block, onDelete }: { block: SketchBlock; onDelete: () => void }) {
  const menu = useMenuAt();
  return (
    <>
      <Sketch block={block} active={false} onDone={nothing} onChange={nothing} menu={menu.bind} />
      {menu.at && <RowMenu at={menu.at} onClose={menu.close} choices={[undoChoice(), 'sep', { icon: 'trash', label: 'Delete sketch', danger: true, onPick: onDelete }]} />}
    </>
  );
}

// ------------------------------------------------------------------ the bar over selected words (PC)

function FormatBar() {
  const [bar, setBar] = useState<{ x: number; top: number; bottom: number; b: boolean; i: boolean; s: boolean; link: boolean } | null>(null);
  /** The address of a link is typed in the bar: the selection it is for. */
  const [linking, setLinking] = useState<{ range: Range; root: HTMLElement } | null>(null);
  const linkingRef = useRef(linking);
  linkingRef.current = linking;
  const [addr, setAddr] = useState('');
  const box = useRef<HTMLDivElement>(null);

  const read = () => {
    if (linkingRef.current) return;
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return setBar(null);
    const r = s.getRangeAt(0);
    const host = r.commonAncestorContainer instanceof Element ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
    const root = host?.closest('.wn-text');
    if (!root || document.activeElement !== root) return setBar(null);
    const rect = r.getBoundingClientRect();
    const node = s.anchorNode;
    setBar({
      x: rect.left + rect.width / 2,
      top: rect.top,
      bottom: rect.bottom,
      b: document.queryCommandState('bold'),
      i: document.queryCommandState('italic'),
      s: document.queryCommandState('strikeThrough'),
      link: !!(node instanceof Element ? node : node?.parentElement)?.closest('a'),
    });
  };
  const readRef = useRef(read);
  readRef.current = read;

  useEffect(() => {
    const again = () => readRef.current();
    document.addEventListener('selectionchange', again);
    window.addEventListener('scroll', again, true);
    window.addEventListener('resize', again);
    return () => {
      document.removeEventListener('selectionchange', again);
      window.removeEventListener('scroll', again, true);
      window.removeEventListener('resize', again);
    };
  }, []);

  if (!bar) return null;
  const rootNow = () => {
    const s = window.getSelection();
    const n = s?.anchorNode;
    return (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>('.wn-text') ?? null;
  };
  const run = (cmd: string) => {
    document.execCommand(cmd);
    read();
  };
  const mark = (kind: 'hl-y' | 'hl-g' | 'hl-r') => {
    const root = rootNow();
    if (root && highlight(root, kind)) changed(root);
    read();
  };
  const link = () => {
    const s = window.getSelection();
    const root = rootNow();
    if (!s || !s.rangeCount || !root) return;
    if (bar.link) return run('unlink');
    const url = asAddress(s.toString());
    if (url) return run2('createLink', url);
    setAddr('');
    setLinking({ range: s.getRangeAt(0).cloneRange(), root });
  };
  const run2 = (cmd: string, value: string) => {
    document.execCommand(cmd, false, value);
    read();
  };
  const endLink = (url: string | null) => {
    const l = linkingRef.current;
    setLinking(null);
    if (!l) return;
    l.root.focus();
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(l.range);
    if (url) document.execCommand('createLink', false, url);
    window.setTimeout(() => readRef.current(), 0);
  };

  // In pixels of the window, set in the page's (lib/zoom.ts).
  const w = (box.current?.offsetWidth ?? 260) * zoom();
  const h = (box.current?.offsetHeight ?? 36) * zoom();
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, bar.x - w / 2));
  const top = bar.top - h - 8 < 8 ? bar.bottom + 8 : bar.top - h - 8;
  return createPortal(
    <div ref={box} className="wn-bar panel" style={{ left: inPage(left), top: inPage(top) }} onMouseDown={(e) => !(e.target as HTMLElement).closest('input') && e.preventDefault()}>
      {linking ? (
        <input
          className="field wn-addr"
          autoFocus
          placeholder="Address of the link"
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              endLink(asAddress(addr) ?? (/^\S+\.\S+$/.test(addr.trim()) ? `https://${addr.trim()}` : null));
            } else if (e.key === 'Escape') {
              e.preventDefault();
              endLink(null);
            }
          }}
          onBlur={() => linkingRef.current && endLink(null)}
        />
      ) : (
        <>
          <button className={`icon-btn${bar.b ? ' active' : ''}`} title="Bold (Ctrl+B)" aria-label="Bold" aria-pressed={bar.b} onClick={() => run('bold')}>
            <Icon name="bold" size={15} />
          </button>
          <button className={`icon-btn${bar.i ? ' active' : ''}`} title="Italic (Ctrl+I)" aria-label="Italic" aria-pressed={bar.i} onClick={() => run('italic')}>
            <Icon name="italic" size={15} />
          </button>
          <button className={`icon-btn${bar.s ? ' active' : ''}`} title="Strike (Ctrl+Shift+X)" aria-label="Strike" aria-pressed={bar.s} onClick={() => run('strikeThrough')}>
            <Icon name="strike" size={15} />
          </button>
          <span className="wn-bar-sep" />
          {(['hl-y', 'hl-g', 'hl-r'] as const).map((k) => (
            <button key={k} className={`wn-hl ${k}`} title={k === 'hl-y' ? 'Highlight yellow' : k === 'hl-g' ? 'Highlight green' : 'Highlight red'} aria-label={k === 'hl-y' ? 'Highlight yellow' : k === 'hl-g' ? 'Highlight green' : 'Highlight red'} onClick={() => mark(k)} />
          ))}
          <span className="wn-bar-sep" />
          <button className={`icon-btn${bar.link ? ' active' : ''}`} title={bar.link ? 'Remove the link' : 'Link'} aria-label={bar.link ? 'Remove the link' : 'Link'} onClick={link}>
            <Icon name="link" size={15} />
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ the bar over the keyboard (phone)

/** On a touch device, what Tab and the bar over selected words do on a PC: in the bar over the
 *  keyboard while a text of the notes has the caret. Its buttons keep the caret where it is. */
function KeysBar() {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [bottom, setBottom] = useState(0);
  const up = useSignal(keyboardUp);
  useEffect(() => {
    const look = () => {
      const a = document.activeElement;
      setRoot(a instanceof HTMLElement && a.classList.contains('wn-text') ? a : null);
    };
    const out = () => window.setTimeout(look, 0);
    const vv = window.visualViewport;
    const place = () => setBottom(vv ? Math.max(0, inPage(window.innerHeight - vv.height - vv.offsetTop)) : 0);
    document.addEventListener('focusin', look);
    document.addEventListener('focusout', out);
    window.addEventListener('resize', place);
    vv?.addEventListener('resize', place);
    vv?.addEventListener('scroll', place);
    look();
    place();
    return () => {
      document.removeEventListener('focusin', look);
      document.removeEventListener('focusout', out);
      window.removeEventListener('resize', place);
      vv?.removeEventListener('resize', place);
      vv?.removeEventListener('scroll', place);
    };
  }, []);
  if (!root || !up) return null;
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  return createPortal(
    <div className="wn-keys" style={{ bottom }} onPointerDown={keep} onMouseDown={keep}>
      <button tabIndex={-1} aria-label="Out" onClick={() => shift(root, true)}>
        <Icon name="outdent" size={19} />
      </button>
      <button tabIndex={-1} aria-label="In" onClick={() => shift(root, false)}>
        <Icon name="indent" size={19} />
      </button>
      <button tabIndex={-1} aria-label="Bold" onClick={() => document.execCommand('bold')}>
        <Icon name="bold" size={19} />
      </button>
      <button tabIndex={-1} aria-label="Highlight" onClick={() => highlight(root, 'hl-y') && changed(root)}>
        <Icon name="highlight" size={19} />
      </button>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ the notes

export function WeeklyNotes({ week, body, version, onChange, head }: { week: string; body: string; version: number; onChange: (body: string) => void; head?: boolean }) {
  const folded = useFoldedCards();
  const [notes, setNotes] = useState<Notes>(() => parseNotes(body));
  const ref = useRef(notes);
  /** The notes as they were after the last step of Undo: the next step goes from here. */
  const committed = useRef(notes);
  const seen = useRef(version);
  /** Counts the notes from outside (OutsideNotes). */
  const [outside, setOutside] = useState(0);
  /** A field to give the caret to after the next render. */
  const [focusTo, setFocusTo] = useState<{ sel: string; end: boolean } | null>(null);
  /** A card dragged by its head (PC): where it would go. */
  const [drag, setDrag] = useState<{ id: string; dy: number; to: number } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  // Notes from outside (another device, Undo and Redo): they replace what shows.
  useEffect(() => {
    if (version === seen.current) return;
    seen.current = version;
    const next = parseNotes(body);
    ref.current = next;
    committed.current = next;
    setNotes(next);
    setOutside((n) => n + 1);
  }, [version, body]);

  useEffect(() => {
    if (!focusTo) return;
    setFocusTo(null);
    const el = list.current?.querySelector<HTMLElement>(focusTo.sel);
    if (!el) return;
    if (el.classList.contains('wn-text')) caretTo(el, focusTo.end);
    else el.focus();
    el.scrollIntoView({ block: 'nearest' });
  }, [focusTo]);

  /** The notes change (and are saved soon), without a step of Undo. */
  const put = (next: Notes) => {
    ref.current = next;
    setNotes(next);
    onChange(serializeNotes({ cards: next.cards.filter((c) => !emptyCard(c)) }));
  };
  /** A step of Undo: from the notes after the last step to the notes now. */
  const step = (label: string, alone = false) => {
    const strip = (n: Notes) => serializeNotes({ cards: n.cards.filter((c) => !emptyCard(c)) });
    const before = strip(committed.current);
    const after = strip(ref.current);
    committed.current = ref.current;
    if (before === after) return;
    remember(label, () => setWeekNotes(week, before), () => setWeekNotes(week, after), alone);
  };
  const change = (next: Notes, label: string) => {
    put(next);
    step(label);
  };
  const cardOf = (id: string) => ref.current.cards.find((c) => c.id === id);
  const setCard = (c: Card, label?: string) => (label ? change(withCard(ref.current, tidy(c)), label) : put(withCard(ref.current, c)));

  const setText = (cardId: string, blockId: string, html: string) => {
    const c = cardOf(cardId);
    if (!c) return;
    put(withCard(ref.current, { ...c, blocks: c.blocks.map((b) => (b.id === blockId && b.type === 'text' ? { ...b, html } : b)) }));
  };

  const newCard = () => {
    const c: Card = { id: newId(), title: '', tint: null, blocks: [{ id: newId(), type: 'text', html: '' }] };
    put({ cards: [c, ...ref.current.cards] });
    setFocusTo({ sel: `[data-card="${c.id}"] .wn-title`, end: true });
  };

  // A note widget of Android (askNewNote): a New note at the top of the week of today, when these
  // notes are on the page or as soon as they come.
  const newCardRef = useRef(newCard);
  newCardRef.current = newCard;
  useEffect(() => {
    if (week !== mondayOf(todayIso())) return;
    const take = () => {
      if (!takeNewNote()) return;
      list.current?.scrollTo({ top: 0 });
      newCardRef.current();
    };
    take();
    window.addEventListener('bento-note', take);
    return () => window.removeEventListener('bento-note', take);
  }, [week]);

  const removeCards = (ids: string[]) => {
    change({ cards: ref.current.cards.filter((c) => !ids.includes(c.id)) }, 'delete');
    toast(ids.length === 1 ? 'Deleted the note.' : `Deleted ${ids.length} notes.`);
  };

  /** The cards that are picked together (lib/marquee.ts: a frame dragged over them, or a click
   *  with Ctrl or Shift, as the tasks of a day): Colour and Delete of the menu of one of them and
   *  the Delete key are then for all of them. A drag from a title that does not have the caret is
   *  a frame too; in the text of a card a drag picks words, as before. */
  const sel = usePicked({ rows: '.wn-card[data-card]', key: 'card', soft: '.wn-title', all: notes.cards.map((c) => c.id), onDelete: removeCards });
  const tintCards = (ids: string[], tint: string | null) => {
    let next = ref.current;
    for (const id of ids) {
      const c = next.cards.find((x) => x.id === id);
      if (c) next = withCard(next, tidy({ ...c, tint }));
    }
    change(next, 'colour');
  };

  const dropBlock = (cardId: string, blockId: string) => {
    const c = cardOf(cardId);
    if (c) setCard({ ...c, blocks: c.blocks.filter((b) => b.id !== blockId) }, 'delete');
  };

  /** Drag a card by its handle (the six dots at the left of its head; a mouse also by the rest of
   *  its head): it goes between two others, never into one. A finger drags only by the handle, so
   *  the list still scrolls under it elsewhere; Move up and Move down are in the menu too. */
  const startDrag = (e: ReactPointerEvent, id: string) => {
    const target = e.target as HTMLElement;
    const byGrip = !!target.closest('.grip');
    if (e.button !== 0 || (e.pointerType === 'touch' && !byGrip) || target.closest('input, button, [contenteditable="true"], [data-popover]')) return;
    if (byGrip) e.preventDefault();
    const scroller = list.current;
    const st0 = scroller?.scrollTop ?? 0;
    const y0 = e.clientY;
    const els = [...(scroller?.querySelectorAll<HTMLElement>('.wn-card') ?? [])];
    const mids = els.filter((el) => el.dataset.card !== id).map((el) => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    let on = false;
    let to = ref.current.cards.findIndex((c) => c.id === id);
    const from = to;
    const pointer = e.pointerId;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      if (on && scroller) {
        // Near the top or the bottom of the list, it scrolls on (as a dragged task does).
        const s = scroller.getBoundingClientRect();
        if (ev.clientY < s.top + 40) scroller.scrollTop -= 14;
        else if (ev.clientY > s.bottom - 40) scroller.scrollTop += 14;
      }
      // Where the pointer is in the list as it was at the start.
      const y = ev.clientY + ((scroller?.scrollTop ?? 0) - st0) * zoom();
      const dy = y - y0;
      if (!on && Math.abs(dy) < 5) return;
      if (!on) document.body.classList.add('dragging-card');
      on = true;
      to = mids.filter((m) => m < y).length;
      setDrag({ id, dy: inPage(dy), to });
    };
    const end = (keep: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      document.body.classList.remove('dragging-card');
      setDrag(null);
      if (on && keep && to !== from) change(moveCard(ref.current, id, to), 'move');
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId === pointer) end(true);
    };
    const cancel = () => end(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
  };

  const others = notes.cards.filter((c) => c.id !== drag?.id);

  return (
    <OutsideNotes.Provider value={outside}>
    <div className="wn">
      {/* The head of the notes, as the head of the days next to it (the line under it too). The
          notes are never put away or made larger (1.75: the buttons are gone). */}
      {head && (
        <div className="pg-h wn-h">
          <span className="month">Weekly notes</span>
        </div>
      )}
      <div
        ref={list}
        className="wn-list"
        // A file dragged over the notes is not taken (text only since 1.81), and the browser
        // does not open it either.
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'none';
        }}
        // A frame dragged over the cards picks them. Not from the head of a card (a drag there
        // moves the card), but from its title.
        onPointerDown={(e) => {
          const on = e.target as HTMLElement;
          if (on.closest('.wn-ch') && !on.closest('.wn-title')) return;
          sel.frame(e);
        }}
      >
        <button className="new-card wn-new" onClick={newCard}>
          <Icon name="plus" size={18} />
          <span>New note</span>
        </button>
        {notes.cards.map((c, i) => (
          <NoteCard
            key={c.id}
            card={c}
            index={i}
            count={notes.cards.length}
            folded={folded.has(c.id)}
            lifted={drag?.id === c.id ? drag.dy : null}
            dropBefore={!!drag && drag.id !== c.id && others.indexOf(c) === drag.to}
            dropAfter={!!drag && drag.id !== c.id && drag.to === others.length && others[others.length - 1] === c}
            onDragHead={(e) => startDrag(e, c.id)}
            onTitle={(title) => setCard({ ...cardOf(c.id)!, title })}
            onTitleDone={() => step('title', true)}
            onTitleEnter={() => {
              const first = cardOf(c.id)?.blocks.find((b) => b.type === 'text');
              if (first) setFocusTo({ sel: `[data-block="${first.id}"]`, end: false });
            }}
            picked={sel.has(c.id)}
            group={sel.group(c.id).length}
            onHold={sel.hold}
            onPick={(e) => sel.click(e, c.id)}
            onTint={(tint) => tintCards(sel.group(c.id), tint)}
            onText={(blockId, html) => setText(c.id, blockId, html)}
            onTextDone={() => step('text', true)}
            onMove={(to) => change(moveCard(ref.current, c.id, to), 'move')}
            fold={{
              some: notes.cards.some((x) => folded.has(x.id)),
              all: notes.cards.every((x) => folded.has(x.id)),
              set: (on) => foldCards(notes.cards.map((x) => x.id), on),
            }}
            onDelete={() => removeCards(sel.group(c.id))}
            onDeleteBlock={(blockId) => dropBlock(c.id, blockId)}
            onLeave={() => {
              // A New note left as it was goes.
              const now = cardOf(c.id);
              if (now && emptyCard(now)) put({ cards: ref.current.cards.filter((x) => x.id !== c.id) });
            }}
            onFocusEnd={() => {
              const texts = cardOf(c.id)?.blocks.filter((b) => b.type === 'text') ?? [];
              const last = texts[texts.length - 1];
              if (last) setFocusTo({ sel: `[data-block="${last.id}"]`, end: true });
            }}
          />
        ))}
      </div>
      {!TOUCH_DEVICE && <FormatBar />}
      {TOUCH_DEVICE && <KeysBar />}
    </div>
    </OutsideNotes.Provider>
  );
}

// ------------------------------------------------------------------ a card

interface CardProps {
  card: Card;
  index: number;
  count: number;
  folded: boolean;
  lifted: number | null;
  dropBefore: boolean;
  dropAfter: boolean;
  onDragHead: (e: ReactPointerEvent) => void;
  /** The card is picked with others (lib/marquee.ts), and how many the choices of its menu are
   *  for (1: it alone). A press and a click with Ctrl or Shift pick it (true: it did). */
  picked: boolean;
  group: number;
  onHold: (e: ReactMouseEvent) => void;
  onPick: (e: ReactMouseEvent) => boolean;
  onTitle: (title: string) => void;
  onTitleDone: () => void;
  onTitleEnter: () => void;
  onTint: (tint: string | null) => void;
  onText: (blockId: string, html: string) => void;
  onTextDone: () => void;
  onMove: (to: number) => void;
  /** Collapse all and Expand all (1.72): whether some or all cards of the week are folded. */
  fold: { some: boolean; all: boolean; set: (fold: boolean) => void };
  onDelete: () => void;
  onDeleteBlock: (blockId: string) => void;
  onLeave: () => void;
  onFocusEnd: () => void;
}

function NoteCard(p: CardProps) {
  const { card } = p;
  const menu = useMenuAt();
  const first = card.blocks.findIndex((b) => b.type === 'text');
  const tint = TINTS.find((t) => t.id === card.tint);
  const many = p.group > 1;
  return (
    <article
      className={`wn-card${p.folded ? ' folded' : ''}${p.lifted !== null ? ' lifted' : ''}${p.dropBefore ? ' drop-before' : ''}${p.dropAfter ? ' drop-after' : ''}${p.picked ? ' picked' : ''}`}
      data-card={card.id}
      data-tint={tint ? tint.id : undefined}
      style={{ ...(tint ? { '--c': TAG_COLORS[tint.id] } : null), ...(p.lifted !== null ? { translate: `0 ${p.lifted}px` } : null), '--i': Math.min(p.index, 12) } as CSSProperties}
      {...menu.bind}
      // With Ctrl or Shift, a click picks the card, or lets it go.
      onMouseDown={p.onHold}
      onClickCapture={(e) => {
        if (!p.onPick(e)) menu.bind.onClickCapture(e);
      }}
      onBlur={(e) => {
        const next = e.relatedTarget as HTMLElement | null;
        if (next ? !e.currentTarget.contains(next) && !next.closest('[data-popover]') : leftByNothing(e.currentTarget)) p.onLeave();
      }}
    >
      <div className="wn-ch" onPointerDown={p.onDragHead}>
        <span className="grip" aria-hidden="true" title="Drag to move" onMouseDown={(e) => e.preventDefault()}>
          <Icon name="grip" size={14} />
        </span>
        <input
          className="wn-title"
          value={card.title}
          placeholder="Title"
          aria-label="Title"
          maxLength={200}
          spellCheck
          onChange={(e) => p.onTitle(e.target.value)}
          onBlur={p.onTitleDone}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              p.onTitleEnter();
            } else if (e.key === 'Escape') e.currentTarget.blur();
          }}
        />
        <span className="grow" />
        <button className="icon-btn note-fold" aria-expanded={!p.folded} aria-label={p.folded ? 'Unfold' : 'Fold'} title={p.folded ? 'Unfold' : 'Fold'} onClick={() => toggleCardFold(card.id)}>
          <Icon name="down" size={15} />
        </button>
      </div>
      {!p.folded && (
        <div
          className="wn-body"
          onClick={(e) => {
            // A click under the text: the caret at its end.
            if (e.target === e.currentTarget) p.onFocusEnd();
          }}
        >
          {card.blocks.map((b, i) =>
            b.type === 'text' ? (
              <NoteText
                key={b.id}
                blockId={b.id}
                html={b.html}
                placeholder={i === first && card.blocks.length === 1 ? 'Notes' : undefined}
                onText={(html) => p.onText(b.id, html)}
                onBlurText={p.onTextDone}
              />
            ) : b.type === 'image' ? (
              <Picture key={b.id} block={b} onDelete={() => p.onDeleteBlock(b.id)} />
            ) : (
              <SketchBox key={b.id} block={b} onDelete={() => p.onDeleteBlock(b.id)} />
            ),
          )}
        </div>
      )}
      {menu.at && (
        <RowMenu
          at={menu.at}
          onClose={menu.close}
          // Several cards are picked: Colour and Delete are for all of them, and a move is not there.
          title={many ? `${p.group} notes` : undefined}
          choices={[
            undoChoice(),
            'sep',
            {
              icon: 'palette',
              label: 'Colour',
              key: many ? undefined : tint?.name,
              sub: [
                ...TINTS.map((t) => ({ icon: 'palette', dot: TAG_COLORS[t.id], label: t.name, key: !many && t.id === card.tint ? '✓' : undefined, onPick: () => p.onTint(t.id) })),
                'sep' as const,
                { icon: 'palette', dot: null, label: 'No colour', key: many || card.tint ? undefined : '✓', onPick: () => p.onTint(null) },
              ],
            },
            'sep',
            { icon: 'up', label: 'Move up', disabled: many || p.index === 0, onPick: () => p.onMove(p.index - 1) },
            { icon: 'down', label: 'Move down', disabled: many || p.index === p.count - 1, onPick: () => p.onMove(p.index + 1) },
            'sep',
            { icon: 'foldAll', label: 'Collapse all', disabled: p.fold.all, onPick: () => p.fold.set(true) },
            { icon: 'unfoldAll', label: 'Expand all', disabled: !p.fold.some, onPick: () => p.fold.set(false) },
            'sep',
            { icon: 'trash', label: many ? 'Delete notes' : 'Delete note', danger: true, onPick: p.onDelete },
          ]}
        />
      )}
    </article>
  );
}
