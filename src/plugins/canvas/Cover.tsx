import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { readCover } from './coverData';
import { ElementView } from './elements';

/** Room around what is on it, in px of the card. */
const EDGE = 12;
/** A canvas with one small thing on it does not fill its card with it. */
const LARGEST = 0.6;

/** What is on a canvas, small, on its card: the things themselves (coverData.ts), so it is sharp
 *  and follows the look of Bento. */
export const Cover = memo(function Cover({ raw }: { raw: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const cover = useMemo(() => readCover(raw), [raw]);
  const byId = useMemo(() => new Map(cover?.els.map((e) => [e.id, e])), [cover]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize((s) => (s?.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  let style: React.CSSProperties | undefined;
  if (cover && size?.w) {
    const { box: b } = cover;
    const k = Math.min((size.w - 2 * EDGE) / Math.max(1, b.w), (size.h - 2 * EDGE) / Math.max(1, b.h), LARGEST);
    style = { transform: `translate(${(size.w - b.w * k) / 2 - b.x * k}px, ${(size.h - b.h * k) / 2 - b.y * k}px) scale(${k})` };
  }
  return (
    <div ref={box} className="cv-cover cv-scene" aria-hidden="true">
      {cover && style && (
        <div className="cv-cover-world" style={style}>
          {cover.els.map((el) => (
            <ElementView key={el.id} el={el} zoomStep={1} editing={false} cover lookup={(id) => byId.get(id)} />
          ))}
        </div>
      )}
    </div>
  );
});
