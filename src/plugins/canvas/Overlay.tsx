// Over the canvas, in pixels of the screen: the selection, its handles and its bar, the frame of a
// drag, the crop. Sizes stay the same at every zoom.

import { useRef } from 'react';
import type { ImageElement } from './model';
import { imageUrl } from './media';
import { useSignal } from '../../lib/signal';
import { selectionBounds } from './actions';
import type { Session } from './doc';
import type { Editor, Handle } from './editor';
import { arrowEnds, boxOfElement, boxOfRect, boxStyle, pointIn, rectToScreen, worldToScreen, type Point, type SBox } from './geometry';
import { usePanLayer, useStoreVersion } from './hooks';
import { ContextToolbar } from './Toolbars';
import { cornerDeg, rotateCursor } from './cursors';

const CORNERS: Handle[] = ['nw', 'ne', 'se', 'sw'];
const SIDES: Handle[] = ['n', 'e', 's', 'w'];

/** Direction of a handle from the centre of the box: -1, 0 or 1 in x and y. */
function dirOf(h: Handle): Point {
  return { x: h.includes('w') ? -1 : h.includes('e') ? 1 : 0, y: h.includes('n') ? -1 : h.includes('s') ? 1 : 0 };
}

/** Class of a handle: a round dot at a corner, a short bar along a side. */
function handleClass(h: Handle): string {
  return h.length === 2 ? 'handle corner' : h === 'n' || h === 's' ? 'handle side ns' : 'handle side ew';
}

function handleStyle(h: Handle, b: SBox): React.CSSProperties {
  const d = dirOf(h);
  const p = pointIn(b, (d.x * b.w) / 2, (d.y * b.h) / 2);
  return { left: p.x, top: p.y, cursor: resizeCursor(h, b.deg), transform: b.deg ? `rotate(${b.deg}deg)` : undefined };
}

const RESIZE_CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];

/** The resize cursor of a handle on a box that is rotated by deg. */
function resizeCursor(h: Handle, deg: number): string {
  const d = dirOf(h);
  const a = (Math.atan2(d.y, d.x) * 180) / Math.PI + deg;
  return RESIZE_CURSORS[((Math.round(a / 45) % 4) + 4) % 4];
}

/** Rotate areas: just outside each corner of the box (PureRef style). */
function RotateZones({ b }: { b: SBox }) {
  return (
    <>
      {CORNERS.map((h) => {
        const d = dirOf(h);
        const p = pointIn(b, d.x * (b.w / 2 + 13), d.y * (b.h / 2 + 13));
        return (
          <div
            key={h}
            className="rotate-zone"
            data-rotate={h}
            title="Drag to turn (Shift: steps of 15°)"
            style={{ left: p.x - 10, top: p.y - 10, transform: b.deg ? `rotate(${b.deg}deg)` : undefined, cursor: rotateCursor(cornerDeg(h, b.deg)) }}
          />
        );
      })}
    </>
  );
}

/** `bar`: the bar of the selection stands next to it (not on a phone: there it is at the bottom,
 *  CanvasView.tsx). */
export function Overlay({ editor, session, bar }: { editor: Editor; session: Session; bar: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  const cam = usePanLayer(editor, layer);
  const sel = useSignal(editor.selection);
  const marquee = useSignal(editor.marquee);
  const crop = useSignal(editor.cropping);
  const editing = useSignal(editor.editing);
  const tool = useSignal(editor.tool);
  const rotating = useSignal(editor.rotating);
  const bindTarget = useSignal(editor.bindTarget);
  useStoreVersion(session);

  const selected = [...sel].map((id) => session.store.get(id)).filter((e) => !!e);
  const box = selectionBounds(session, sel);
  const sbox = box ? rectToScreen(cam, box) : null;
  const movable = selected.some((e) => !e.locked);
  const single = selected.length === 1 ? selected[0] : null;
  // Sticky notes stay square: corners only.
  const sides = single && (single.type === 'shape' || single.type === 'frame' || single.type === 'text');
  const showHandles = sbox && movable && tool === 'select' && !crop && !editing;
  // One element: its own (rotated) box. More elements: the box around all.
  const b = single ? boxOfElement(cam, single) : sbox ? boxOfRect(sbox) : null;
  // One arrow: a dot at each end (drag it to move the end), no box.
  const arrow = single?.type === 'arrow' ? single : null;
  const ends = arrow ? arrowEnds(arrow, (id) => session.store.get(id)) : null;
  const showRotate = showHandles && !arrow && editor.rotatable().length > 0;
  const bindEl = bindTarget ? session.store.get(bindTarget) : undefined;

  return (
    <div ref={layer} className="overlay">
      {selected.length > 1 && selected.map((e) => <div key={e.id} className="sel-outline" style={{ ...boxStyle(boxOfElement(cam, e)), opacity: 0.6 }} />)}
      {b && !crop && !arrow && <div className="sel-box" style={{ ...boxStyle(b, 1), borderStyle: selected.every((e) => e.locked) ? 'dashed' : 'solid' }} />}
      {b && showRotate && <RotateZones b={b} />}
      {b && showHandles && !arrow && [...(sides ? SIDES : []), ...CORNERS].map((h) => <div key={h} className={handleClass(h)} data-handle={h} style={handleStyle(h, b)} />)}
      {ends &&
        !crop &&
        (['a', 'b'] as const).map((k) => {
          const p = worldToScreen(cam, ends[k].x, ends[k].y);
          return (
            <div
              key={k}
              className={`arrow-end${arrow!.locked || tool !== 'select' ? ' locked' : ''}`}
              data-arrow-end={k}
              title={k === 'a' ? 'Drag to move the start' : 'Drag to move the end'}
              style={{ left: p.x, top: p.y }}
            />
          );
        })}
      {bindEl && <div className="pin-target" style={boxStyle(boxOfElement(cam, bindEl), 2)} />}
      {rotating && (
        <div className="rotate-tag" style={{ left: rotating.x + 18, top: rotating.y + 18 }}>
          {Math.round(rotating.deg)}°
        </div>
      )}

      {marquee && (() => {
        const r = rectToScreen(cam, marquee);
        return <div className="marquee" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />;
      })()}

      {crop && <CropUi editor={editor} session={session} />}

      {bar && sbox && !crop && !editing && tool === 'select' && <ContextToolbar editor={editor} session={session} box={sbox} />}
    </div>
  );
}

function CropUi({ editor, session }: { editor: Editor; session: Session }) {
  const crop = useSignal(editor.cropping);
  if (!crop) return null;
  const cam = editor.camera.value;
  const el = session.store.get(crop.id) as ImageElement | undefined;
  if (!el) return null;
  const full = rectToScreen(cam, crop.full);
  const c = rectToScreen(cam, crop.crop);
  const flip = el.flipX || el.flipY ? `scale(${el.flipX ? -1 : 1}, ${el.flipY ? -1 : 1})` : undefined;
  // A rotated image: the crop view turns around the centre of the image.
  const deg = el.r ?? 0;
  const mid = worldToScreen(cam, el.x + el.w / 2, el.y + el.h / 2);
  const turn = { cx: mid.x, cy: mid.y, w: 0, h: 0, deg };
  const corners = [pointIn(turn, c.x - mid.x, c.y + c.h - mid.y), pointIn(turn, c.x + c.w - mid.x, c.y + c.h - mid.y), pointIn(turn, c.x - mid.x, c.y - mid.y)];
  const below = { x: Math.min(...corners.map((q) => q.x)), y: Math.max(...corners.map((q) => q.y)) };
  return (
    <>
      <div style={{ position: 'absolute', inset: 0, transform: deg ? `rotate(${deg}deg)` : undefined, transformOrigin: `${mid.x}px ${mid.y}px` }}>
        <img
          src={imageUrl(el.asset)}
          alt=""
          style={{ position: 'absolute', left: full.x, top: full.y, width: full.w, height: full.h, opacity: 0.35, transform: flip, filter: el.gray ? 'grayscale(1)' : undefined }}
        />
        <div
          data-crop="move"
          style={{ position: 'absolute', left: c.x, top: c.y, width: c.w, height: c.h, outline: '2px solid #fff', overflow: 'hidden', pointerEvents: 'auto', cursor: 'move' }}
        >
          <img
            src={imageUrl(el.asset)}
            alt=""
            draggable={false}
            style={{ position: 'absolute', left: full.x - c.x, top: full.y - c.y, width: full.w, height: full.h, maxWidth: 'none', transform: flip, filter: el.gray ? 'grayscale(1)' : undefined, pointerEvents: 'none' }}
          />
        </div>
        {[...SIDES, ...CORNERS].map((h) => (
          <div key={h} className={handleClass(h)} data-crop={h} style={{ ...handleStyle(h, boxOfRect(c)), cursor: resizeCursor(h, deg) }} />
        ))}
      </div>
      <div className="panel cv-crop" data-ui style={{ left: Math.max(8, below.x), top: Math.min(below.y + 10, editor.size.h - 56) }}>
        <button className="btn" onClick={() => editor.cancelCrop()}>
          Cancel
        </button>
        <button className="btn primary" onClick={() => editor.commitCrop()}>
          Done
        </button>
      </div>
    </>
  );
}
