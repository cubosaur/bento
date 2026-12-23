import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CanvasElement } from './model';
import { backgroundLayer, DotLayer } from './background';
import { rotateCursor } from './cursors';
import { ERASER_RADIUS, ERASER_TRAIL_MS, type Editor } from './editor';
import { ElementView, penPath } from './elements';
import { fontsVersion } from './fonts';
import { bounds, contains, intersects, union, viewRect, type Rect } from './geometry';
import { theme } from '../../lib/look';
import { useSignal } from '../../lib/signal';
import type { Session } from './doc';
import { useStoreVersion } from './hooks';
import { Overlay } from './Overlay';
import { frameColors, ink } from './palette';
import { prefs } from './prefs';
import { TextEditor } from './TextEditor';

function zoomStepOf(z: number): number {
  return Math.pow(2, Math.round(Math.log2(z)));
}

/** The plate under all items: an almost invisible box as large as all items.
 *  The browser does not merge an item into the layer under it if the layer would then be mostly
 *  empty (it saves memory so). The items of a canvas are far apart, so on a busy canvas each item
 *  got a layer of its own (704 of them on one), and each step of a pan went over all of
 *  them (130 ms a frame) and drew them one by one (gaps, flicker). With the plate under them,
 *  the items merge into one layer (13 layers, 17 ms a frame). It grows when items go past its
 *  edge (with a wide margin, so not on each step of a drag), and gets smaller when there is
 *  much less to cover. */
function usePlate(session: Session, version: number): Rect | null {
  const last = useRef<Rect | null>(null);
  return useMemo(() => {
    const r = union(session.store.all().map(bounds));
    if (!r) return (last.current = null);
    const old = last.current;
    const fits = old && contains(old, r);
    const tooBig = old && old.w * old.h > 9 * Math.max(1, (r.w + 8000) * (r.h + 8000));
    if (fits && !tooBig) return old;
    const m = Math.max(4000, Math.max(r.w, r.h) * 0.5);
    return (last.current = { x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
  }, [session, version]);
}

/** The items on the page: the view and this part of it on each side. */
const KEEP = 0.75;
/** A render when the view comes nearer than this part of it to the edge of that area. */
const NEAR = 0.25;

export function Viewport({ editor, session, bar, children }: { editor: Editor; session: Session; bar: boolean; children?: React.ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<HTMLCanvasElement>(null);
  const version = useStoreVersion(session);
  const tool = useSignal(editor.tool);
  const panning = useSignal(editor.panning);
  const editing = useSignal(editor.editing);
  const dropHint = useSignal(editor.dropHint);
  const rotating = useSignal(editor.rotating);
  const erasing = useSignal(editor.erasing);
  const frameTarget = useSignal(editor.frameTarget);
  const rigidFrames = useSignal(editor.rigidFrames);
  // Nothing before the first camera (the layout effect below sets it before the first paint).
  const [view, setView] = useState<{ rect: Rect; step: number }>({ rect: { x: 0, y: 0, w: 0, h: 0 }, step: 1 });

  // Camera -> CSS transforms (no React render on each move), for busy canvases:
  // - The canvas: .world is a layer of its own (will-change: transform) that a pan only moves;
  //   .world-zoom in it scales. While the zoom changes, and 250 ms after it, .world is not a
  //   layer (.zooming): the browser draws the view at the exact zoom (canvas.css). A plate under
  //   the items (usePlate) keeps them in one layer.
  // - The dots or grid: a layer that a pan only moves (background.ts); drawn again only for a
  //   new zoom, kind, strength or look (the dots also after a long pan).
  // - The items on the page: those in a wide area around the view (KEEP); a render only when
  //   the view comes near the edge of that area (NEAR), or for a new zoom step.
  useLayoutEffect(() => {
    editor.root = rootRef.current;
    let zoomEnd: ReturnType<typeof setTimeout> | undefined;
    let lastZ = editor.camera.value.z;
    let bgKey = '';
    const dots = dotsRef.current ? new DotLayer(dotsRef.current) : null;
    let kept: Rect = { x: 0, y: 0, w: 0, h: 0 };
    let keptStep = 0;
    const apply = () => {
      const c = editor.camera.value;
      const { background, strength } = prefs.value;
      const light = theme.value === 'light';
      const bg = bgRef.current;
      if (bg) {
        const layer = backgroundLayer(background, c, strength / 100, light);
        if ((layer?.key ?? '') !== bgKey) {
          bgKey = layer?.key ?? '';
          bg.style.backgroundImage = layer?.backgroundImage ?? 'none';
          bg.style.backgroundSize = layer?.backgroundSize ?? '';
          bg.style.width = layer ? `calc(100% + ${layer.tile}px)` : '100%';
          bg.style.height = layer ? `calc(100% + ${layer.tile}px)` : '100%';
        }
        bg.style.transform = layer ? `translate(${layer.x}px, ${layer.y}px)` : '';
      }
      dots?.update(background === 'dots' ? c : null, editor.size.w, editor.size.h, strength / 100, light);
      const world = worldRef.current;
      const zoom = zoomRef.current;
      if (world && zoom) {
        // A pan only moves .world: a pure move of a layer of its own, which the browser does
        // without going over the items again. With the zoom in the same transform, each step
        // of a pan rebuilt the layer data of all items (about 100 ms on a busy canvas).
        world.style.transform = `translate(${c.x}px, ${c.y}px)`;
        if (c.z !== lastZ || !zoom.style.transform) {
          lastZ = c.z;
          zoom.style.transform = `scale(${c.z})`;
          // While the zoom changes: no layer (see canvas.css .world.zooming).
          world.classList.add('zooming');
          clearTimeout(zoomEnd);
          zoomEnd = setTimeout(() => world.classList.remove('zooming'), 250);
        }
      }
      const { w, h } = editor.size;
      const r = viewRect(c, w, h);
      const step = zoomStepOf(c.z);
      const nx = r.w * NEAR;
      const ny = r.h * NEAR;
      const inside = r.x - nx >= kept.x && r.y - ny >= kept.y && r.x + r.w + nx <= kept.x + kept.w && r.y + r.h + ny <= kept.y + kept.h;
      // After a zoom in, the area is much larger than needed: a new one (fewer items to keep).
      const tooLarge = kept.w > r.w * (1 + 2 * KEEP) * 3 || kept.h > r.h * (1 + 2 * KEEP) * 3;
      if (!inside || tooLarge) {
        const mx = r.w * KEEP;
        const my = r.h * KEEP;
        kept = { x: r.x - mx, y: r.y - my, w: r.w + 2 * mx, h: r.h + 2 * my };
      } else if (step === keptStep) return;
      // A new zoom step alone (sizes of names, full images): the same items render again, none
      // is added or removed. A render in pieces (React may stop between items): a pan or a zoom
      // does not wait for it.
      keptStep = step;
      const next = { rect: kept, step };
      startTransition(() => setView(next));
    };
    apply();
    const off = editor.camera.subscribe(apply);
    const offBg = prefs.subscribe(apply);
    const offTheme = theme.subscribe(apply);
    const ro = new ResizeObserver(apply);
    if (rootRef.current) ro.observe(rootRef.current);
    return () => {
      off();
      offBg();
      offTheme();
      ro.disconnect();
      clearTimeout(zoomEnd);
    };
  }, [editor]);

  // Wheel needs a non-passive listener (preventDefault stops the page zoom).
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    el.addEventListener('wheel', editor.onWheel, { passive: false });
    return () => el.removeEventListener('wheel', editor.onWheel);
  }, [editor]);

  const visible = useMemo(() => {
    const all = session.store.all();
    const sel = editor.selection.value;
    return all.filter((el: CanvasElement) => el.type === 'arrow' || sel.has(el.id) || el.id === editing || intersects(view.rect, bounds(el)));
  }, [version, view, editing, session, editor]);
  const lookup = useMemo(() => (id: string) => session.store.get(id), [session]);
  const plate = usePlate(session, version);

  // Text boxes get the size that shows: when the canvas was read, when texts come into view or
  // change (also from another device), and when a font has loaded. Not a text that someone types (it
  // changes size). Cheap: refitTexts measures only texts that it did not measure as they are.
  const fontsVer = useSignal(fontsVersion);
  const synced = useSignal(session.ready);
  useEffect(() => {
    const raf = requestAnimationFrame(() => editor.refitTexts());
    return () => cancelAnimationFrame(raf);
  }, [editor, view, fontsVer, synced, version]);

  const cls = ['cv-root'];
  if (panning) cls.push('panning');
  else if (rotating) cls.push('rotating');
  else if (tool === 'hand') cls.push('tool-hand');
  else if (tool === 'eraser') cls.push('tool-eraser');
  else if (tool !== 'select') cls.push('tool-create');

  return (
    <div
      ref={rootRef}
      data-no-swipe
      className={cls.join(' ')}
      style={rotating ? ({ '--rotate-cursor': rotateCursor(rotating.dir) } as React.CSSProperties) : undefined}
      onPointerDown={editor.onPointerDown}
      onPointerMove={editor.onPointerMove}
      onPointerUp={editor.onPointerUp}
      onPointerCancel={editor.onPointerCancel}
      onPointerLeave={editor.onPointerLeave}
      onContextMenu={editor.onContextMenu}
      onDoubleClick={editor.onDoubleClick}
      onDragStart={editor.onDragStart}
      onDragOver={editor.onDragOver}
      onDragLeave={editor.onDragLeave}
      onDrop={editor.onDrop}
    >
      <div ref={bgRef} className="cv-bg" />
      <canvas ref={dotsRef} className="cv-bg cv-dots" style={{ display: 'none' }} />
      {/* Two layers: .world only moves (a pan), .world-zoom only zooms. */}
      <div ref={worldRef} className="world">
        <div ref={zoomRef} className="world-zoom">
          {plate && <div className="world-plate" style={{ left: plate.x, top: plate.y, width: plate.w, height: plate.h }} />}
          {visible.map((el) => (
            <ElementView
              key={el.id}
              el={el}
              zoomStep={view.step}
              editing={el.id === editing}
              faded={erasing.has(el.id)}
              hot={el.id === frameTarget}
              rigid={rigidFrames.has(el.id)}
              lookup={lookup}
            />
          ))}
          <Ghosts editor={editor} />
          <DraftView editor={editor} />
          <EraserTrail editor={editor} />
          <TextEditor editor={editor} session={session} />
        </div>
      </div>
      <Overlay editor={editor} session={session} bar={bar} />
      {dropHint && <div className="drop-hint">Drop pictures here</div>}
      {children}
    </div>
  );
}

function Ghosts({ editor }: { editor: Editor }) {
  const ghosts = useSignal(editor.images.ghosts);
  return (
    <>
      {ghosts.map((g) => (
        <div key={g.key} className="ghost" style={{ left: g.x, top: g.y, width: g.w, height: g.h }}>
          {g.url && <img src={g.url} alt="" />}
          <svg width="48" height="48" viewBox="0 0 48 48" style={{ position: 'relative', width: 48, height: 48, transform: `scale(${1 / editor.camera.value.z})` }} aria-label="Adding a picture">
            <circle cx="24" cy="24" r="18" fill="rgb(0 0 0 / 0.5)" stroke="var(--g44)" strokeWidth="4" />
            <circle cx="24" cy="24" r="18" fill="none" stroke="var(--accent)" strokeWidth="4" strokeDasharray={`${g.progress * 113} 113`} transform="rotate(-90 24 24)" />
          </svg>
        </div>
      ))}
    </>
  );
}

function DraftView({ editor }: { editor: Editor }) {
  const d = useSignal(editor.draft);
  const z = editor.camera.value.z;
  if (!d) return null;
  const color = ink(d.kind === 'pen' || d.kind === 'arrow' ? editor.inkColor : editor.shapeColor);
  if (d.kind === 'pen' && d.points) {
    return (
      <svg style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }} width={1} height={1}>
        <path d={penPath(d.points, editor.penWidth / z)} fill={color} />
      </svg>
    );
  }
  if (d.kind === 'arrow' && d.a && d.b) {
    return (
      <svg style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }} width={1} height={1}>
        <line x1={d.a.x} y1={d.a.y} x2={d.b.x} y2={d.b.y} stroke={color} strokeWidth={3 / z} strokeLinecap="round" />
      </svg>
    );
  }
  if (d.rect) {
    const r = d.rect;
    if (d.kind === 'frame') {
      const fc = frameColors(editor.frameColor);
      return <div className="el el-frame" style={{ left: r.x, top: r.y, width: r.w, height: r.h, opacity: 0.8, background: fc.bg, borderColor: fc.border }} />;
    }
    return (
      <svg style={{ position: 'absolute', left: r.x, top: r.y, overflow: 'visible' }} width={Math.max(1, r.w)} height={Math.max(1, r.h)}>
        {d.kind === 'ellipse' ? (
          <ellipse cx={r.w / 2} cy={r.h / 2} rx={r.w / 2} ry={r.h / 2} fill="none" stroke={color} strokeWidth={editor.shapeWidth / z} />
        ) : (
          <rect width={r.w} height={r.h} rx={4} fill="none" stroke={color} strokeWidth={editor.shapeWidth / z} />
        )}
      </svg>
    );
  }
  return null;
}

/** The way of the eraser: a short grey trail that gets shorter when the pointer stops. */
function EraserTrail({ editor }: { editor: Editor }) {
  const trail = useSignal(editor.eraserTrail);
  const [, tick] = useState(0);
  // While there is a trail: drop its old points on each frame.
  useEffect(() => {
    if (!trail.length) return;
    const raf = requestAnimationFrame(() => {
      const now = performance.now();
      const keep = editor.eraserTrail.value.filter((p) => now - p.t < ERASER_TRAIL_MS);
      if (keep.length !== editor.eraserTrail.value.length) editor.eraserTrail.set(keep);
      else tick((n) => n + 1);
    });
    return () => cancelAnimationFrame(raf);
  });
  if (trail.length < 2) return null;
  const z = editor.camera.value.z;
  return (
    <svg className="eraser-trail" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }} width={1} height={1}>
      <polyline
        points={trail.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke="var(--g8a)"
        strokeOpacity={0.4}
        strokeWidth={(ERASER_RADIUS * 1.2) / z}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

