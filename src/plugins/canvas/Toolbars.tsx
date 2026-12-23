// The bars on a canvas: the tools (bottom left on a PC, along the bottom on a phone) with the
// colours and widths of the tool in the hand, the bar of what is picked, and the zoom at the right.

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { RowMenu, type Choice } from '../../components/ItemMenus';
import { TOUCH_DEVICE } from '../../lib/app';
import { useSignal } from '../../lib/signal';
import { history, redo, undo } from '../../lib/undo';
import { selectionBounds } from './actions';
import type { Session } from './doc';
import type { Editor, Tool } from './editor';
import { DEFAULT_FONT, FONT_KEYS, FONTS, fontDef, fontStyle } from './fonts';
import type { Rect } from './geometry';
import { useStoreVersion } from './hooks';
import type { CanvasElement, StickyElement, TextElement } from './model';
import { colorName, frameColors, INK, INK_KEYS, nearestWidth, PEN_WIDTHS, STICKY, STICKY_KEYS, WIDTHS } from './palette';
import { prefs, setPrefs, type Background } from './prefs';

/** On a bar a press is not one on the canvas. */
const stop = (e: React.PointerEvent) => e.stopPropagation();

function Btn({ icon, label, active, disabled, onClick }: { icon: string; label: string; active?: boolean; disabled?: boolean; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <button className={`icon-btn${active ? ' active' : ''}`} aria-label={label} title={label} aria-pressed={active} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={18} />
    </button>
  );
}

const Line = () => <i className="cv-line" />;

// ---------- the tools ----------

const TOOLS: Record<Exclude<Tool, 'hand'>, { icon: string; label: string; word: string }> = {
  select: { icon: 'select', label: 'Select (V)', word: 'Select' },
  text: { icon: 'text', label: 'Text (T)', word: 'Text' },
  sticky: { icon: 'note', label: 'Sticky note (N)', word: 'Sticky note' },
  pen: { icon: 'pen', label: 'Pen (P)', word: 'Pen' },
  eraser: { icon: 'eraser', label: 'Eraser (E): over lines and shapes', word: 'Eraser' },
  arrow: { icon: 'arrow', label: 'Arrow (A)', word: 'Arrow' },
  rect: { icon: 'rect', label: 'Shape (R rectangle, O ellipse)', word: 'Rectangle' },
  ellipse: { icon: 'ellipse', label: 'Ellipse (O)', word: 'Ellipse' },
  frame: { icon: 'frame', label: 'Frame (F)', word: 'Frame' },
};

function ToolBtn({ editor, tool }: { editor: Editor; tool: Exclude<Tool, 'hand'> }) {
  const now = useSignal(editor.tool);
  const active = now === tool || (tool === 'rect' && now === 'ellipse');
  // The key that picks a tool again puts it away (a phone has no Escape).
  return <Btn icon={active && now === 'ellipse' ? 'ellipse' : TOOLS[tool].icon} label={TOUCH_DEVICE ? TOOLS[tool].word : TOOLS[tool].label} active={active} onClick={() => editor.setTool(active ? 'select' : tool)} />;
}

const UndoBtns = ({ only }: { only?: boolean }) => {
  const h = useSignal(history);
  return (
    <>
      <Btn icon="undo" label={h.undo ? `Undo ${h.undo} (Ctrl+Z)` : 'Undo (Ctrl+Z)'} disabled={!h.undo} onClick={undo} />
      {!only && <Btn icon="redo" label={h.redo ? `Redo ${h.redo} (Ctrl+Y)` : 'Redo (Ctrl+Y)'} disabled={!h.redo} onClick={redo} />}
    </>
  );
};

/** `phone`: along the bottom, with the rare tools behind More, and the bar of what is picked in
 *  its place while something is. */
export function Tools({ editor, session, phone }: { editor: Editor; session: Session; phone: boolean }) {
  const tool = useSignal(editor.tool);
  const picked = useSignal(editor.selection);
  const crop = useSignal(editor.cropping);
  const editing = useSignal(editor.editing);
  useStoreVersion(session);
  if (crop || (phone && editing)) return null;
  if (phone && tool === 'select' && picked.size > 0) return <PickedBar editor={editor} session={session} />;
  const options = tool !== 'select' && tool !== 'hand' && tool !== 'eraser';
  return (
    <div className={`cv-tools${phone ? ' phone' : ''}`} data-ui onPointerDown={stop}>
      {options && <ToolOptions key={tool === 'ellipse' ? 'rect' : tool} editor={editor} tool={tool} />}
      <div className="cv-bar panel" role="toolbar" aria-label="Tools">
        <ToolBtn editor={editor} tool="select" />
        {!phone && <Btn icon="hand" label="Hand (hold Space)" active={tool === 'hand'} onClick={() => editor.setTool(tool === 'hand' ? 'select' : 'hand')} />}
        {!phone && <Line />}
        <ToolBtn editor={editor} tool="text" />
        <ToolBtn editor={editor} tool="sticky" />
        <ToolBtn editor={editor} tool="pen" />
        <ToolBtn editor={editor} tool="eraser" />
        {!phone && (
          <>
            <ToolBtn editor={editor} tool="arrow" />
            <ToolBtn editor={editor} tool="rect" />
            <ToolBtn editor={editor} tool="frame" />
          </>
        )}
        <Btn icon="image" label={TOUCH_DEVICE ? 'Add a picture' : 'Add a picture (I)'} onClick={() => editor.pickFiles()} />
        {!phone && <Line />}
        <UndoBtns only={phone} />
        {phone && <MoreTools editor={editor} />}
      </div>
    </div>
  );
}

/** The phone: the tools that are used less, and what the zoom bar and the keys do on a PC. */
function MoreTools({ editor }: { editor: Editor }) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const tool = useSignal(editor.tool);
  const rare = tool === 'arrow' || tool === 'rect' || tool === 'ellipse' || tool === 'frame' ? tool : null;
  const pick = (t: 'arrow' | 'rect' | 'ellipse' | 'frame'): Choice => ({ icon: TOOLS[t].icon, label: TOOLS[t].word, onPick: () => editor.setTool(t) });
  return (
    <>
      <Btn icon={rare ? TOOLS[rare].icon : 'more'} label="More" active={!!rare || !!at} onClick={(e) => setAt(at ? null : e.currentTarget)} />
      {at && (
        <RowMenu
          anchor={at}
          onClose={() => setAt(null)}
          choices={[
            pick('arrow'),
            pick('rect'),
            pick('ellipse'),
            pick('frame'),
            'sep',
            { icon: 'redo', label: 'Redo', disabled: !history.value.redo, onPick: redo },
            { icon: 'selectAll', label: 'Select all', onPick: () => editor.selectAll() },
            { icon: 'fit', label: 'Fit all', onPick: () => editor.fitAll() },
            backgroundChoice(),
            { icon: 'expand', label: 'Only the canvas', onPick: () => editor.full.set(true) },
          ]}
        />
      )}
    </>
  );
}

/** A line as wide as this one, for the button of a width. */
const WidthLine = ({ px }: { px: number }) => (
  <svg width="22" height="16" viewBox="0 0 22 16" aria-hidden="true">
    <line x1="5" y1="8" x2="17" y2="8" stroke="currentColor" strokeWidth={Math.min(px * 0.75, 10)} strokeLinecap="round" />
  </svg>
);

const fontTitle = (key: string): string => `${FONTS[key].label} (${FONTS[key].job.toLowerCase()})`;

/** Colour, width and font for the next thing of the tool in the hand. They stay for this visit. */
function ToolOptions({ editor, tool }: { editor: Editor; tool: Tool }) {
  const [, again] = useState(0);
  const isSticky = tool === 'sticky';
  const isShape = tool === 'rect' || tool === 'ellipse';
  const isFrame = tool === 'frame';
  const keys = isSticky ? STICKY_KEYS : INK_KEYS;
  const color = isSticky ? editor.stickyColor : isShape ? editor.shapeColor : isFrame ? editor.frameColor : editor.inkColor;
  const width = tool === 'pen' ? editor.penWidth : isShape ? editor.shapeWidth : null;
  const font = tool === 'text' ? editor.textFont : isSticky ? editor.stickyFont : null;
  const set = (change: () => void) => () => {
    change();
    again((n) => n + 1);
  };
  let i = 0;
  const order = () => ({ '--i': i++ }) as CSSProperties;
  return (
    <div className="cv-opts panel">
      {isShape &&
        (['rect', 'ellipse'] as const).map((t) => (
          <button key={t} className={`cv-w${tool === t ? ' active' : ''}`} style={order()} aria-label={TOOLS[t].word} title={TOOLS[t].word} aria-pressed={tool === t} onClick={() => editor.setTool(t)}>
            <Icon name={TOOLS[t].icon} size={16} />
          </button>
        ))}
      {isShape && <Line />}
      {keys.map((k) => (
        <button
          key={k}
          className={`color-dot${color === k ? ' active' : ''}`}
          aria-label={colorName(k)}
          title={colorName(k)}
          aria-pressed={color === k}
          style={{ background: isSticky ? STICKY[k].bg : isFrame ? frameColors(k).swatch : INK[k], ...order() }}
          onClick={set(() => {
            if (isSticky) editor.stickyColor = k;
            else if (isShape) editor.shapeColor = k;
            else if (isFrame) editor.frameColor = k;
            else editor.inkColor = k;
          })}
        />
      ))}
      {(width !== null || font !== null) && <Line />}
      {width !== null &&
        (tool === 'pen' ? PEN_WIDTHS : WIDTHS).map((w) => (
          <button
            key={w.px}
            className={`cv-w${width === w.px ? ' active' : ''}`}
            style={order()}
            aria-label={`${w.label} line`}
            title={`${w.label} line`}
            aria-pressed={width === w.px}
            onClick={set(() => {
              if (tool === 'pen') editor.penWidth = w.px;
              else editor.shapeWidth = w.px;
            })}
          >
            <WidthLine px={w.px} />
          </button>
        ))}
      {font !== null &&
        FONT_KEYS.map((k) => (
          <button
            key={k}
            className={`cv-w cv-font${font === k ? ' active' : ''}`}
            style={{ ...fontStyle(k), ...order() }}
            aria-label={`Font ${FONTS[k].label}`}
            title={fontTitle(k)}
            aria-pressed={font === k}
            onClick={set(() => {
              if (tool === 'text') editor.textFont = k;
              else editor.stickyFont = k;
            })}
          >
            Aa
          </button>
        ))}
    </div>
  );
}

// ---------- what is picked ----------

/** The font of what is picked: "Aa" in it, and a list of the fonts, each name in its own. */
function FontPicker({ editor, current }: { editor: Editor; current: string | undefined }) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const key = FONTS[current ?? ''] ? current! : DEFAULT_FONT;
  return (
    <>
      <button className={`icon-btn cv-font${at ? ' active' : ''}`} style={fontStyle(key)} aria-label={`Font: ${fontDef(key).label}`} title={`Font: ${fontTitle(key)}`} aria-haspopup="menu" aria-expanded={!!at} onClick={(e) => setAt(at ? null : e.currentTarget)}>
        Aa
      </button>
      {at && (
        <RowMenu
          anchor={at}
          onClose={() => setAt(null)}
          choices={FONT_KEYS.map((k): Choice => ({ icon: k === key ? 'check' : '', label: FONTS[k].label, key: <span style={fontStyle(k)}>{FONTS[k].job}</span>, onPick: () => editor.setFont(k) }))}
        />
      )}
    </>
  );
}

/** The colours of what is picked as one button on a phone, side by side on a PC. */
function Colors({ editor, keys, look }: { editor: Editor; keys: string[]; look: (k: string) => string }) {
  return (
    <>
      {keys.map((k) => (
        <button key={k} className="color-dot small" aria-label={colorName(k)} title={colorName(k)} style={{ background: look(k) }} onClick={() => editor.setColor(k)} />
      ))}
    </>
  );
}

/** What can be done with what is picked, the same on a PC (over it) and a phone (at the bottom). */
function pickedParts(editor: Editor, session: Session, menu: (e: React.MouseEvent<HTMLButtonElement>) => void, phone: boolean): ReactNode {
  const sel = [...editor.selection.value].map((id) => session.store.get(id)).filter((e): e is CanvasElement => !!e);
  if (!sel.length) return null;
  const more = <Btn icon="more" label="More" onClick={menu} />;
  if (sel.every((e) => e.locked))
    return (
      <>
        <span className="cv-word">Locked</span>
        <Btn icon="lock" label="Unlock (Ctrl+Shift+L)" active onClick={() => editor.toggleLock()} />
        {more}
      </>
    );
  const images = sel.filter((e) => e.type === 'image');
  const inked = sel.some((e) => e.type === 'text' || e.type === 'pen' || e.type === 'shape' || e.type === 'arrow');
  const stickies = sel.some((e) => e.type === 'sticky');
  // Only frames: their quieter colours.
  const frames = sel.every((e) => e.type === 'frame');
  const paper = stickies && !inked;
  const texts = sel.filter((e): e is TextElement => e.type === 'text');
  const written = sel.filter((e): e is TextElement | StickyElement => e.type === 'text' || e.type === 'sticky');
  const single = sel.length === 1 ? sel[0] : null;
  // Widths: the one nearest to how wide the lines show now. A line of the pen has its own ones.
  const lined = sel.filter((e) => e.type === 'pen' || e.type === 'shape');
  const first = lined.find((e) => e.type === 'pen') ?? lined[0];
  const widths = first?.type === 'pen' ? PEN_WIDTHS : WIDTHS;
  const width = first ? nearestWidth((('stroke' in first && first.stroke) || 3) * editor.camera.value.z, widths) : null;
  const grouped = sel.some((e) => e.group);
  return (
    <>
      {phone && <Btn icon="trash" label="Delete" onClick={() => editor.deleteSelection()} />}
      {phone && single && !single.locked && (single.type === 'text' || single.type === 'sticky' || single.type === 'shape' || single.type === 'frame') && <Btn icon="text" label="Write" onClick={() => editor.startEditing(single.id)} />}
      {phone && <Btn icon="selectAll" label="Pick more" active={editor.adding.value} onClick={() => editor.adding.set(!editor.adding.value)} />}
      {phone && <Line />}
      {images.length > 0 && (
        <>
          {single && <Btn icon="crop" label="Crop (X, or double-click)" onClick={() => editor.startCrop(images[0].id)} />}
          <Btn icon="flipH" label="Flip horizontal (Shift+H)" onClick={() => editor.flipX()} />
          <Btn icon="flipV" label="Flip vertical (Shift+V)" onClick={() => editor.flipY()} />
          <Btn icon="gray" label="Greyscale (G)" active={images.every((e) => e.type === 'image' && e.gray)} onClick={() => editor.toggleGray()} />
          <Line />
        </>
      )}
      {(inked || stickies || frames) && (
        <>
          <Colors editor={editor} keys={paper ? STICKY_KEYS : INK_KEYS} look={(k) => (frames ? frameColors(k).swatch : paper ? STICKY[k].bg : INK[k])} />
          <Line />
        </>
      )}
      {width !== null && (
        <>
          {widths.map((w, i) => (
            <button key={w.px} className={`cv-w${width === i ? ' active' : ''}`} aria-label={`${w.label} line`} title={`${w.label} line`} aria-pressed={width === i} onClick={() => editor.setWidth(i)}>
              <WidthLine px={w.px} />
            </button>
          ))}
          <Line />
        </>
      )}
      {written.length > 0 && (
        <>
          <FontPicker editor={editor} current={written[0].font} />
          {texts.length > 0 && (
            <>
              <Btn icon="textSmaller" label="Smaller text (Ctrl+Shift+,)" onClick={() => editor.textSize(-1)} />
              <Btn icon="textBigger" label="Larger text (Ctrl+Shift+.)" onClick={() => editor.textSize(1)} />
              <Btn icon="bold" label="Bold" active={texts.every((t) => t.bold)} onClick={() => editor.setBold(!texts.every((t) => t.bold))} />
            </>
          )}
          <Line />
        </>
      )}
      {sel.length > 1 && (
        <>
          <Btn icon="alignL" label="Align left (Alt+A)" onClick={() => editor.align('left')} />
          <Btn icon="alignC" label="Align centre (Alt+H)" onClick={() => editor.align('center')} />
          <Btn icon="alignT" label="Align top (Alt+W)" onClick={() => editor.align('top')} />
          <Btn icon="alignM" label="Align middle (Alt+V)" onClick={() => editor.align('middle')} />
          <Btn icon="rows" label="Arrange in rows" onClick={() => editor.arrange()} />
          <Btn icon={grouped ? 'ungroup' : 'group'} label={grouped ? 'Ungroup (Ctrl+Shift+G)' : 'Group (Ctrl+G)'} active={grouped} onClick={() => (grouped ? editor.ungroup() : editor.group())} />
          <Line />
        </>
      )}
      <Btn icon="front" label="Bring to front (Ctrl+])" onClick={() => editor.front()} />
      <Btn icon="back" label="Send to back (Ctrl+[)" onClick={() => editor.back()} />
      {more}
    </>
  );
}

/** The menu of what is picked, from the button at the end of its bar. */
const openMenu = (editor: Editor) => (e: React.MouseEvent<HTMLButtonElement>) => {
  const b = e.currentTarget.getBoundingClientRect();
  editor.menu.set({ x: b.left, y: b.bottom + 6, world: editor.clientToWorld(b.left, b.top) });
};

/** On a PC: over what is picked, or under it when there is no room. */
export function ContextToolbar({ editor, session, box }: { editor: Editor; session: Session; box: Rect }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  useEffect(() => {
    const w = ref.current?.offsetWidth ?? 0;
    if (w && Math.abs(w - width) > 1) setWidth(w);
  });
  const parts = pickedParts(editor, session, openMenu(editor), false);
  if (!parts) return null;
  const view = editor.size;
  const left = Math.max(8, Math.min(box.x + box.w / 2 - width / 2, view.w - width - 8));
  // Room for the places at the corners that turn it.
  const room = selectionTurned(editor, session) ? 78 : 62;
  const over = box.y - room;
  const under = box.y + box.h + 24;
  // A thing larger than the view: over its lower edge, clear of the bars.
  const top = over > 8 ? over : under < view.h - 120 ? under : 12;
  return (
    <div ref={ref} className="cv-ctx panel" data-ui style={{ left, top }} onPointerDown={stop}>
      {parts}
    </div>
  );
}

const selectionTurned = (editor: Editor, session: Session): boolean => !!selectionBounds(session, editor.selection.value) && editor.selected().some((e) => e.r);

/** On a phone: at the bottom, where the tools are else. It scrolls to the side. */
function PickedBar({ editor, session }: { editor: Editor; session: Session }) {
  useSignal(editor.adding);
  return (
    <div className="cv-tools phone" data-ui onPointerDown={stop}>
      <div className="cv-bar panel cv-picked" role="toolbar" aria-label="What is picked">
        {pickedParts(editor, session, openMenu(editor), true)}
      </div>
    </div>
  );
}

// ---------- the ground and the zoom ----------

export const BACKGROUNDS: { id: Background; label: string; icon: string }[] = [
  { id: 'plain', label: 'Plain', icon: 'bgPlain' },
  { id: 'dots', label: 'Dots', icon: 'bgDots' },
  { id: 'grid', label: 'Grid', icon: 'bgGrid' },
];

const backgroundRows = (): Choice[] => {
  const { background, strength } = prefs.value;
  return [
    ...BACKGROUNDS.map((b): Choice => ({ icon: b.icon, label: b.label, key: b.id === background ? <Icon name="check" size={14} /> : undefined, onPick: () => setPrefs({ background: b.id }) })),
    ...(background === 'plain' ? [] : (['sep', { icon: 'strength', label: 'Strength', key: `${strength}%`, slide: { min: 10, max: 100, value: strength, onChange: (n) => setPrefs({ strength: n }) } }] as Choice[])),
  ];
};

/** Background, with its list in the same menu. */
export const backgroundChoice = (): Choice => ({ icon: BACKGROUNDS.find((b) => b.id === prefs.value.background)!.icon, label: 'Background', sub: backgroundRows() });

function BackgroundPicker() {
  const { background } = useSignal(prefs);
  const [at, setAt] = useState<HTMLElement | null>(null);
  const now = BACKGROUNDS.find((b) => b.id === background)!;
  return (
    <>
      <Btn icon={now.icon} label={`Background: ${now.label.toLowerCase()}`} active={!!at} onClick={(e) => setAt(at ? null : e.currentTarget)} />
      {at && <RowMenu anchor={at} width={200} onClose={() => setAt(null)} choices={backgroundRows()} />}
    </>
  );
}

/** Bottom right on a PC. `full`: the rest of Bento stepped aside; its first button brings it back. */
export function ZoomBar({ editor }: { editor: Editor }) {
  // Only the zoom: a pan does not draw the bar again.
  const pct = useSyncExternalStore(editor.camera.subscribe, () => Math.round(editor.camera.value.z * 100));
  const full = useSignal(editor.full);
  return (
    <div className="cv-zoom cv-bar panel" data-ui role="toolbar" aria-label="View" onPointerDown={stop}>
      <Btn icon={full ? 'collapse' : 'expand'} label={full ? 'The rest of Bento (Tab)' : 'Only the canvas (Tab)'} active={full} onClick={() => editor.full.set(!full)} />
      <BackgroundPicker />
      <Line />
      <Btn icon="minus" label="Zoom out (−)" onClick={() => editor.zoomBy(0.8)} />
      <button className="cv-pct" title="100% (1)" onClick={() => editor.zoomTo(1)}>
        {pct}%
      </button>
      <Btn icon="plus" label="Zoom in (+)" onClick={() => editor.zoomBy(1.25)} />
      <Btn icon="fit" label="Fit all, or what is picked (Z)" onClick={() => editor.fit()} />
      <Line />
      <Btn icon="help" label="Keys (H)" onClick={() => editor.help.set(true)} />
    </div>
  );
}
