import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ink } from './canvas/palette';
import { penPath, penShape, simplify } from './canvas/pen';
import { newId } from '../../lib/api';
import type { useMenuAt } from '../../lib/app';
import { SKETCH_MAX_H, SKETCH_W, type SketchBlock, type Stroke } from './weekNotes';
import { Icon } from '../../components/Icon';

/** The colours of the pen of a sketch (the ink of the canvas: white is near-black on the light look). */
const COLORS = ['white', 'red', 'orange', 'yellow', 'green', 'blue'] as const;
const COLOR_NAMES: Record<string, string> = { white: 'Ink', red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', blue: 'Blue' };
/** The width of a line, in units of the sketch. */
const SIZE = 4.5;
/** How near the eraser has to come to a line to take it (units). */
const REACH = 9;

// The pen and colour last used, for the next sketch too (this window only).
let lastTool: 'pen' | 'eraser' = 'pen';
let lastColor = 'white';

function distance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Does a line come within reach of a point? */
function touches(s: Stroke, x: number, y: number): boolean {
  const p = s.points;
  if (p.length === 2) return Math.hypot(p[0] - x, p[1] - y) <= REACH + s.size / 2;
  for (let i = 0; i + 3 < p.length; i += 2) if (distance(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= REACH + s.size / 2) return true;
  return false;
}

/** A sketch in a card of the weekly notes (1.69): the pen of the canvas in a box. A click brings
 *  its pen (and its tools); a click outside it, Escape or the back button of the phone put it
 *  away. It grows when a line comes near its lower edge. Each line, and each sweep of the
 *  eraser, is a step of Undo. */
export function Sketch({ block, active, onActivate, onDone, onChange, menu }: { block: SketchBlock; active: boolean; onActivate?: () => void; onDone: () => void; onChange: (b: SketchBlock) => void; menu: ReturnType<typeof useMenuAt>['bind'] }) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [tool, setTool] = useState(lastTool);
  const [color, setColor] = useState(lastColor);
  const [draft, setDraft] = useState<number[] | null>(null);
  const [erased, setErased] = useState<ReadonlySet<string>>(new Set());
  const blockRef = useRef(block);
  blockRef.current = block;

  // Away when the pointer goes down outside it, or with Escape.
  useEffect(() => {
    if (!active) return;
    const down = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-popover]')) onDone();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[data-popover]')) {
        e.preventDefault();
        onDone();
      }
    };
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [active, onDone]);

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    const round = (v: number) => Math.round(v * 10) / 10;
    return [round(((e.clientX - r.left) * SKETCH_W) / r.width), round(((e.clientY - r.top) * blockRef.current.h) / r.height)];
  };

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!active || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = at(e);
    if (tool === 'pen') {
      let pts = [...start];
      setDraft(pts);
      const move = (ev: PointerEvent) => {
        for (const c of ev.getCoalescedEvents?.() ?? [ev]) pts = [...pts, ...at(c)];
        setDraft(pts);
      };
      const up = () => {
        svg.current?.removeEventListener('pointermove', move);
        svg.current?.removeEventListener('pointerup', up);
        svg.current?.removeEventListener('pointercancel', up);
        setDraft(null);
        const points = simplify(pts, 0.6);
        const b = blockRef.current;
        let low = 0;
        for (let i = 1; i < points.length; i += 2) low = Math.max(low, points[i]);
        // Near the lower edge: more room under it.
        const h = low > b.h - 40 ? Math.min(SKETCH_MAX_H, Math.round(low + 90)) : b.h;
        onChange({ ...b, h, strokes: [...b.strokes, { id: newId(), color, size: SIZE, points }] });
      };
      svg.current!.addEventListener('pointermove', move);
      svg.current!.addEventListener('pointerup', up);
      svg.current!.addEventListener('pointercancel', up);
    } else {
      const gone = new Set<string>();
      const take = (x: number, y: number) => {
        let more = false;
        for (const s of blockRef.current.strokes) if (!gone.has(s.id) && touches(s, x, y)) gone.add(s.id), (more = true);
        if (more) setErased(new Set(gone));
      };
      take(...start);
      const move = (ev: PointerEvent) => {
        for (const c of ev.getCoalescedEvents?.() ?? [ev]) take(...at(c));
      };
      const up = () => {
        svg.current?.removeEventListener('pointermove', move);
        svg.current?.removeEventListener('pointerup', up);
        svg.current?.removeEventListener('pointercancel', up);
        setErased(new Set());
        const b = blockRef.current;
        if (gone.size) onChange({ ...b, strokes: b.strokes.filter((s) => !gone.has(s.id)) });
      };
      svg.current!.addEventListener('pointermove', move);
      svg.current!.addEventListener('pointerup', up);
      svg.current!.addEventListener('pointercancel', up);
    }
  };

  const pick = (t: 'pen' | 'eraser', c?: string) => {
    setTool(t);
    lastTool = t;
    if (c) {
      setColor(c);
      lastColor = c;
    }
  };

  return (
    <div
      ref={box}
      className={`wn-sketch${active ? ' sk-on' : ''}${active && tool === 'eraser' ? ' erasing' : ''}`}
      title={active || !onActivate ? undefined : 'A click: draw'}
      onClick={() => !active && onActivate?.()}
      {...(active ? {} : menu)}
    >
      <svg ref={svg} viewBox={`0 0 ${SKETCH_W} ${block.h}`} style={{ aspectRatio: `${SKETCH_W} / ${block.h}` }} onPointerDown={down}>
        {block.strokes.map((s) => (
          <path key={s.id} d={penShape(s.points, s.size).d} fill={ink(s.color)} opacity={erased.has(s.id) ? 0.25 : undefined} />
        ))}
        {draft && <path d={penPath(draft, SIZE)} fill={ink(color)} />}
      </svg>
      {active && (
        <div className="sk-tools panel" onPointerDown={(e) => e.stopPropagation()}>
          <button className={`icon-btn${tool === 'pen' ? ' active' : ''}`} aria-pressed={tool === 'pen'} title="Pen" onClick={() => pick('pen')}>
            <Icon name="pen" size={15} />
          </button>
          <button className={`icon-btn${tool === 'eraser' ? ' active' : ''}`} aria-pressed={tool === 'eraser'} title="Eraser" onClick={() => pick('eraser')}>
            <Icon name="eraser" size={15} />
          </button>
          <span className="sk-sep" />
          {COLORS.map((c) => (
            <button key={c} className={`color-dot${tool === 'pen' && color === c ? ' active' : ''}`} style={{ background: ink(c) }} title={COLOR_NAMES[c]} aria-label={COLOR_NAMES[c]} onClick={() => pick('pen', c)} />
          ))}
        </div>
      )}
    </div>
  );
}
