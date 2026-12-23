// The things on a canvas, in the coordinates of the canvas. React.memo: a thing
// renders again only when its object changes (doc.ts) or its level of detail changes.

import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import getStroke from 'perfect-freehand';
import type {
  ArrowElement,
  CanvasElement,
  FrameElement,
  ImageElement,
  LinkElement,
  PenElement,
  ShapeElement,
  StickyElement,
  TextElement,
} from './model';
import { PREVIEW_MAX_SIDE, shortUrl } from './model';
import { imageUrl, previewUrl, thumbUrl } from './media';
import { glideUntil, motionOn, popInIfFresh } from './motion';
import { fontStyle, fontsVersion } from './fonts';
import { arrowEnds, type Point } from './geometry';
import { useSignal } from '../../lib/signal';
import { frameColors, ink, sticky, tint } from './palette';
import { STICKY_FOLD, STICKY_LINE, STICKY_PAD, stickyFontSize } from './stickyText';

export interface ViewProps {
  el: CanvasElement;
  /** Zoom rounded to a power of 2 (level of detail). */
  zoomStep: number;
  /** Element being edited as text: hide its text (the editor shows it). */
  editing: boolean;
  /** A pen stroke or a shape that the eraser touched: it goes when the eraser is released. */
  faded?: boolean;
  /** A frame that dragged elements go into when they are released here. */
  hot?: boolean;
  /** A frame that a person resizes now: no spring. */
  rigid?: boolean;
  /** On the card of a canvas: the small copies of the pictures. */
  cover?: boolean;
  lookup: (id: string) => CanvasElement | undefined;
}

/** CSS of a rotated element: it turns around the centre of its box. */
export function rotationStyle(el: CanvasElement): React.CSSProperties | undefined {
  if (!el.r || el.type === 'arrow' || el.type === 'frame') return undefined;
  return { transform: `rotate(${el.r}deg)`, transformOrigin: `${el.w / 2}px ${el.h / 2}px` };
}

// ------------------------------------------------------------------ image

const ImageView = memo(function ImageView({ el, zoomStep, cover }: { el: ImageElement; zoomStep: number; cover: boolean }) {
  const [missing, setMissing] = useState(false);
  const [fullReady, setFullReady] = useState(false);
  const crop = el.crop ?? { x: 0, y: 0, w: el.nw, h: el.nh };
  const sx = el.w / Math.max(1, crop.w);
  const sy = el.h / Math.max(1, crop.h);
  const imgBox = { left: -crop.x * sx, top: -crop.y * sy, width: el.nw * sx, height: el.nh * sy };
  // Device pixels of the full image on screen. Use the full image when the preview is too small.
  const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  const shownWidth = imgBox.width * zoomStep * dpr;
  const previewWidth = el.nw * Math.min(1, PREVIEW_MAX_SIDE / Math.max(el.nw, el.nh));
  const needFull = !cover && shownWidth > previewWidth * 1.25;
  useEffect(() => {
    if (!needFull) setFullReady(false);
  }, [needFull]);
  const flip = el.flipX || el.flipY ? `scale(${el.flipX ? -1 : 1}, ${el.flipY ? -1 : 1})` : undefined;
  return (
    <div className="el el-image" data-id={el.id} style={{ left: el.x, top: el.y, width: el.w, height: el.h, ...rotationStyle(el) }}>
      <div style={{ position: 'absolute', inset: 0, transform: flip, filter: el.gray ? 'grayscale(1)' : undefined }}>
        {!missing && (
          <img
            src={cover ? thumbUrl(el.asset) : previewUrl(el.asset)}
            alt=""
            draggable={false}
            // Drawn with the tile. "async" let the browser draw tiles first without
            // the image and again later with it: images popped in, and on a busy canvas each of
            // these passes stopped the view for a moment.
            decoding="sync"
            style={{ ...imgBox, visibility: needFull && fullReady ? 'hidden' : 'visible' }}
            onError={() => setMissing(true)}
          />
        )}
        {!missing && needFull && (
          <img
            src={imageUrl(el.asset)}
            alt=""
            draggable={false}
            // Shown only after decode() (onLoad): then it is ready, and drawn with the tile.
            decoding="sync"
            style={{ ...imgBox, opacity: fullReady ? 1 : 0 }}
            // Only when it is decoded: "loaded" is not "ready to draw", and the
            // preview went away a frame before the full image showed (a flash).
            onLoad={(e) => void e.currentTarget.decode().then(
              () => setFullReady(true),
              () => setFullReady(true),
            )}
          />
        )}
      </div>
      {missing && <div className="missing">{cover ? null : 'Picture missing'}</div>}
    </div>
  );
});

// ------------------------------------------------------------------ text, sticky

const TextView = memo(function TextView({ el, editing }: { el: TextElement; editing: boolean }) {
  return (
    <div
      className="el el-text"
      data-id={el.id}
      style={{
        left: el.x,
        top: el.y,
        width: el.autoW === false ? el.w : undefined,
        minWidth: 4,
        fontSize: el.size,
        ...fontStyle(el.font),
        color: ink(el.color),
        fontWeight: el.bold ? 700 : 400,
        textAlign: el.align ?? 'left',
        visibility: editing ? 'hidden' : 'visible',
        whiteSpace: el.autoW === false ? 'pre-wrap' : 'pre',
        ...rotationStyle(el),
      }}
    >
      {el.text || ' '}
    </div>
  );
});

/** Paper of a sticky note: a square with a folded bottom-right corner. */
function StickyPaper({ color, w, h }: { color: string | undefined; w: number; h: number }) {
  const c = sticky(color);
  const f = Math.min(w, h) * STICKY_FOLD;
  // The shadow: box shadows on an element of its own, cut along the line of
  // the folded corner. Before: two drop-shadow filters on the note, slow to draw on a busy
  // canvas (each note needed a picture of its own for the filter).
  const m = Math.min(w, h) * 0.4;
  return (
    <>
      <div className="sticky-shadow" style={{ clipPath: `polygon(${-m}px ${-m}px, ${w + m}px ${-m}px, ${w + m}px ${h - f - m}px, ${w - f - m}px ${h + m}px, ${-m}px ${h + m}px)` }} />
      <div className="sticky-paper" style={{ background: c.bg, clipPath: `polygon(0 0, 100% 0, 100% ${h - f}px, ${w - f}px 100%, 0 100%)` }} />
      <div
        className="sticky-fold"
        style={{ width: f, height: f, background: `linear-gradient(135deg, color-mix(in srgb, ${c.bg} 90%, #fff) 0%, color-mix(in srgb, ${c.bg} 78%, #000) 50%, transparent 50%)` }}
      />
    </>
  );
}

const StickyView = memo(function StickyView({ el, editing }: { el: StickyElement; editing: boolean }) {
  const c = sticky(el.color);
  const pad = Math.min(el.w, el.h) * STICKY_PAD;
  // The text size depends on the font: a font that loads later makes a new size.
  useSignal(fontsVersion);
  return (
    <div className="el el-sticky" data-id={el.id} style={{ left: el.x, top: el.y, width: el.w, height: el.h, color: c.fg, '--s': Math.min(el.w, el.h) / 200, ...rotationStyle(el) } as React.CSSProperties}>
      <StickyPaper color={el.color} w={el.w} h={el.h} />
      <div
        className="sticky-text"
        style={{ padding: pad, fontSize: stickyFontSize(el.text, el.w, el.h, el.font), ...fontStyle(el.font), lineHeight: STICKY_LINE, visibility: editing ? 'hidden' : 'visible' }}
      >
        <span>{el.text}</span>
      </div>
    </div>
  );
});

// ------------------------------------------------------------------ shapes, pen, arrow

/** Width of the line where a click hits a pen stroke or the line of a shape: about this many
 *  px on the screen. */
const HIT_PX = 14;

const ShapeView = memo(function ShapeView({ el, editing, zoomStep, faded }: { el: ShapeElement; editing: boolean; zoomStep: number; faded: boolean }) {
  const color = ink(el.color);
  const sw = el.stroke || 3;
  const fill = el.fill === 'solid' ? color : el.fill === 'tint' ? tint(el.color) : 'none';
  const shape = (props: React.SVGProps<SVGEllipseElement & SVGRectElement>) =>
    el.kind === 'ellipse' ? (
      <ellipse cx={el.w / 2} cy={el.h / 2} rx={Math.max(0, el.w / 2 - sw / 2)} ry={Math.max(0, el.h / 2 - sw / 2)} {...props} />
    ) : (
      <rect x={sw / 2} y={sw / 2} width={Math.max(0, el.w - sw)} height={Math.max(0, el.h - sw)} rx={4} {...props} />
    );
  // Only the line of a shape can be clicked, so an image or a note inside a
  // shape without fill is easy to pick. A wide line that does not show makes a thin line easy
  // to hit. A filled shape: also inside it.
  return (
    <div className={`el el-shape${faded ? ' erasing' : ''}`} data-id={el.id} style={{ left: el.x, top: el.y, width: el.w, height: el.h, pointerEvents: 'none', ...rotationStyle(el) }}>
      <svg width={el.w} height={el.h}>
        {shape({ fill, stroke: color, strokeWidth: sw, style: { pointerEvents: el.fill === 'none' ? 'none' : 'visiblePainted' } })}
        {shape({ fill: 'none', stroke: 'transparent', strokeWidth: Math.max(sw, HIT_PX / zoomStep), style: { pointerEvents: 'stroke' } })}
      </svg>
      {el.text && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            padding: 8,
            color: el.fill === 'solid' ? 'var(--cv-on-ink)' : color,
            fontSize: 18,
            ...fontStyle(undefined),
            whiteSpace: 'pre-wrap',
            visibility: editing ? 'hidden' : 'visible',
          }}
        >
          {/* The text can be clicked, the empty part of the shape not. */}
          <span style={{ pointerEvents: 'auto' }}>{el.text}</span>
        </div>
      )}
    </div>
  );
});

/** SVG path of a pen stroke: the outline of perfect-freehand, drawn with curves through the
 *  middle points of its sides (straight sides look like corners on fast strokes). */
export function penPath(points: number[], size: number): string {
  const pts: [number, number][] = [];
  for (let i = 0; i + 1 < points.length; i += 2) pts.push([points[i]!, points[i + 1]!]);
  const o = getStroke(pts, { size, thinning: 0.4, smoothing: 0.65, streamline: 0.45, simulatePressure: true });
  if (o.length < 4) return '';
  const f = (v: number) => v.toFixed(2);
  const mid = (a: number[], b: number[]) => `${f((a[0]! + b[0]!) / 2)} ${f((a[1]! + b[1]!) / 2)}`;
  let d = `M${f(o[0]![0])} ${f(o[0]![1])}Q${f(o[1]![0])} ${f(o[1]![1])} ${mid(o[1]!, o[2]!)}T`;
  for (let i = 2; i < o.length - 1; i++) d += `${mid(o[i]!, o[i + 1]!)} `;
  return d + 'Z';
}

/** Outlines of pen strokes: perfect-freehand is slow for long strokes, and a
 *  stroke that comes into view again was computed again. The points of a stroke that did not
 *  change are the same array (store.ts), so they are the key; a change gives a new array. */
const penShapes = new WeakMap<number[], { size: number; d: string; line: string }>();

export function penShape(points: number[], size: number): { d: string; line: string } {
  const hit = penShapes.get(points);
  if (hit && hit.size === size) return hit;
  let line = '';
  for (let i = 0; i + 1 < points.length; i += 2) line += `${points[i]},${points[i + 1]} `;
  const shape = { size, d: penPath(points, size), line };
  penShapes.set(points, shape);
  return shape;
}

const PenView = memo(function PenView({ el, zoomStep, faded }: { el: PenElement; zoomStep: number; faded: boolean }) {
  const { d, line } = penShape(el.points, el.stroke || 4);
  return (
    <div
      className={`el el-pen${faded ? ' erasing' : ''}`}
      data-id={el.id}
      style={{ left: el.x, top: el.y, width: el.w, height: el.h, pointerEvents: 'none', ...rotationStyle(el) }}
    >
      {/* The stroke is wider than the line of its points: no clip at the box. */}
      <svg width={Math.max(1, el.w)} height={Math.max(1, el.h)} style={{ overflow: 'visible' }}>
        <path d={d} fill={ink(el.color)} pointerEvents="visiblePainted" style={{ pointerEvents: 'visiblePainted' }} />
        {/* A wide line along the points that does not show: a click near a thin stroke selects
            it, and an arrow end can go on it. */}
        <polyline
          points={line}
          fill="none"
          stroke="transparent"
          strokeWidth={Math.max(el.stroke || 4, HIT_PX / zoomStep)}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ pointerEvents: 'stroke' }}
        />
      </svg>
    </div>
  );
});

export function arrowHead(a: Point, b: Point, size: number): string {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const l = { x: b.x - size * Math.cos(ang - 0.45), y: b.y - size * Math.sin(ang - 0.45) };
  const r = { x: b.x - size * Math.cos(ang + 0.45), y: b.y - size * Math.sin(ang + 0.45) };
  return `M${l.x} ${l.y}L${b.x} ${b.y}L${r.x} ${r.y}`;
}

function ArrowView({ el, lookup }: { el: ArrowElement; lookup: (id: string) => CanvasElement | undefined }) {
  const { a, b } = arrowEnds(el, lookup);
  const color = ink(el.color);
  const sw = el.stroke || 3;
  const head = Math.max(10, sw * 4);
  const minX = Math.min(a.x, b.x) - head;
  const minY = Math.min(a.y, b.y) - head;
  const la = { x: a.x - minX, y: a.y - minY };
  const lb = { x: b.x - minX, y: b.y - minY };
  return (
    <div className="el" data-id={el.id} style={{ left: minX, top: minY, width: 1, height: 1, pointerEvents: 'none' }}>
      <svg width={1} height={1} style={{ overflow: 'visible' }}>
        <g stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <line x1={la.x} y1={la.y} x2={lb.x} y2={lb.y} />
          {(el.head ?? 'end') !== 'none' && <path d={arrowHead(la, lb, head)} />}
          {el.head === 'both' && <path d={arrowHead(lb, la, head)} />}
          {/* Wide invisible line: easier to click. */}
          <line x1={la.x} y1={la.y} x2={lb.x} y2={lb.y} stroke="transparent" strokeWidth={Math.max(14, sw * 3)} style={{ pointerEvents: 'stroke' }} />
        </g>
      </svg>
    </div>
  );
}

// ------------------------------------------------------------------ link

/** A web address: its name and where it goes. It opens from its icon and from its menu, so a
 *  click can pick it and a drag can move it as everything else. */
const LinkView = memo(function LinkView({ el, cover }: { el: LinkElement; cover: boolean }) {
  const k = el.h / 52;
  return (
    <div className="el el-link" data-id={el.id} style={{ left: el.x, top: el.y, width: el.w / k, height: 52, transform: `${el.r ? `translate(${el.w / 2}px, ${el.h / 2}px) rotate(${el.r}deg) translate(${-el.w / 2}px, ${-el.h / 2}px) ` : ''}scale(${k})`, transformOrigin: '0 0' }}>
      {cover ? (
        <span className="el-link-open">
          <Icon name="link" size={17} />
        </span>
      ) : (
        <a className="el-link-open" href={el.url} target="_blank" rel="noreferrer" title={`Open ${shortUrl(el.url)}`} draggable={false} data-open>
          <Icon name="link" size={17} />
        </a>
      )}
      <span className="el-link-words">
        <b>{el.title}</b>
        <small>{shortUrl(el.url)}</small>
      </span>
    </div>
  );
});

// ------------------------------------------------------------------ frame

/** Spring of a frame box: stiffness (1/s²) and damping (1/s). It overshoots a little. */
const FRAME_K = 380;
const FRAME_C = 24;

interface BoxSpring {
  /** Edges left, top, right, bottom: where the box shows, its speed, where it goes. */
  p: number[];
  v: number[];
  t: number[];
  raf: number;
  last: number;
}

/** The box of a frame goes to a new size on a spring: it grows around a new
 *  element, holds on to a dragged one, and lets go with a bounce. It writes the style of the
 *  frame and its name directly (no render on each step). A move of the whole frame, a frame
 *  that a person resizes, and "reduce motion": no spring. */
function useFrameSpring(el: FrameElement, fs: number, rigid: boolean, body: React.RefObject<HTMLDivElement | null>, label: React.RefObject<HTMLDivElement | null>, eps: number) {
  const st = useRef<BoxSpring | null>(null);
  useLayoutEffect(() => {
    const target = [el.x, el.y, el.x + el.w, el.y + el.h];
    const write = (p: number[]) => {
      const b = body.current;
      const l = label.current;
      if (b) {
        b.style.left = `${p[0]}px`;
        b.style.top = `${p[1]}px`;
        b.style.width = `${Math.max(0, p[2]! - p[0]!)}px`;
        b.style.height = `${Math.max(0, p[3]! - p[1]!)}px`;
      }
      if (l) {
        l.style.left = `${p[0]}px`;
        l.style.top = `${p[1]! - fs * 1.6}px`;
      }
    };
    const s = st.current;
    const stop = () => {
      if (s?.raf) cancelAnimationFrame(s.raf);
      if (s) s.raf = 0;
      delete body.current?.dataset.spring;
    };
    if (!s || rigid || !motionOn()) {
      stop();
      st.current = { p: target, v: [0, 0, 0, 0], t: target, raf: 0, last: 0 };
      write(target);
      return;
    }
    // Same size: the whole frame moves (with its elements). The spring moves with it, but not
    // for undo and redo (its elements glide too, motion.ts glideFrom).
    const dw = target[2]! - target[0]! - (s.t[2]! - s.t[0]!);
    const dh = target[3]! - target[1]! - (s.t[3]! - s.t[1]!);
    if (Math.abs(dw) < 1e-6 && Math.abs(dh) < 1e-6 && performance.now() > glideUntil) {
      const dx = target[0]! - s.t[0]!;
      const dy = target[1]! - s.t[1]!;
      s.p = s.p.map((v, i) => v + (i % 2 === 0 ? dx : dy));
    }
    s.t = target;
    // At rest already (a move of the whole frame, a new zoom): nothing to animate.
    if (!s.raf && s.v.every((v) => v === 0) && s.p.every((v, i) => Math.abs(v - target[i]!) <= eps)) {
      s.p = target;
      write(target);
      return;
    }
    write(s.p);
    if (s.raf) return;
    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - s.last) / 1000));
      s.last = now;
      let moving = false;
      for (let i = 0; i < 4; i++) {
        const a = FRAME_K * (s.t[i]! - s.p[i]!) - FRAME_C * s.v[i]!;
        s.v[i]! += a * dt;
        s.p[i]! += s.v[i]! * dt;
        if (Math.abs(s.t[i]! - s.p[i]!) > eps || Math.abs(s.v[i]!) > eps * 20) moving = true;
      }
      if (!moving) {
        s.p = [...s.t];
        s.v = [0, 0, 0, 0];
        s.raf = 0;
        delete body.current?.dataset.spring;
      } else s.raf = requestAnimationFrame(step);
      write(s.p);
    };
    s.last = performance.now();
    s.raf = requestAnimationFrame(step);
    // (A frame that still moves.)
    if (body.current) body.current.dataset.spring = '1';
  }, [el.x, el.y, el.w, el.h, fs, rigid, eps, body, label]);
  useEffect(
    () => () => {
      if (st.current?.raf) cancelAnimationFrame(st.current.raf);
    },
    [],
  );
}

const FrameView = memo(function FrameView({ el, zoomStep, hot, rigid }: { el: FrameElement; zoomStep: number; hot: boolean; rigid: boolean }) {
  // The label keeps about the same size on screen at each zoom.
  const fs = 12 / Math.min(1, zoomStep);
  const fc = frameColors(el.color);
  const body = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  useFrameSpring(el, fs, rigid, body, label, 0.3 / zoomStep);
  return (
    <>
      <div ref={body} data-frame-body={el.id} className={`el el-frame${hot ? ' hot' : ''}`} style={{ left: el.x, top: el.y, width: el.w, height: el.h, background: fc.bg, borderColor: fc.border, '--zs': zoomStep } as React.CSSProperties} />
      <div ref={label} className="el el-frame-label" data-id={el.id} style={{ left: el.x, top: el.y - fs * 1.6, fontSize: fs, color: fc.label }}>
        {el.name || 'Frame'}
      </div>
    </>
  );
});

// ------------------------------------------------------------------ switch

export function ElementView({ el, zoomStep, editing, faded = false, hot = false, rigid = false, cover = false, lookup }: ViewProps) {
  // An element that this person just added pops in (motion.ts).
  useLayoutEffect(() => {
    if (!cover) popInIfFresh(el.id);
  }, [el.id, cover]);
  switch (el.type) {
    case 'image':
      return <ImageView el={el} zoomStep={zoomStep} cover={cover} />;
    case 'text':
      return <TextView el={el} editing={editing} />;
    case 'sticky':
      return <StickyView el={el} editing={editing} />;
    case 'shape':
      return <ShapeView el={el} editing={editing} zoomStep={zoomStep} faded={faded} />;
    case 'pen':
      return <PenView el={el} zoomStep={zoomStep} faded={faded} />;
    case 'arrow':
      return <ArrowView el={el} lookup={lookup} />;
    case 'frame':
      return <FrameView el={el} zoomStep={zoomStep} hot={hot} rigid={rigid} />;
    case 'link':
      return <LinkView el={el} cover={cover} />;
    default:
      return null;
  }
}
