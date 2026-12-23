// How the canvas moves: the pop of a new picture or note, and things that go or
// come back (eraser, Delete, Undo, Redo). The rest is CSS (canvas.css, while <html> has
// data-motion). The choice of the person counts (Settings, Accessibility: lib/look.ts).

import { calm } from '../../lib/look';

/** The spring of motion.css (--m-spring), for the Web Animations API. */
const SPRING =
  'linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.974 53.8%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1.004 83.8%, 1)';

export const motionOn = (): boolean => !calm();

/** Elements that this person just added (dropped, pasted, duplicated, a new sticky note):
 *  they pop onto the canvas when they first show. Not the ones that come from others or
 *  from the file, and not when they show again after a pan. */
const fresh = new Set<string>();

export function markFresh(ids: Iterable<string>): void {
  if (!motionOn()) return;
  const list = [...ids];
  for (const id of list) fresh.add(id);
  setTimeout(() => list.forEach((id) => fresh.delete(id)), 3000);
}

/** The element of this id just showed: pop it in if it is fresh. */
export function popInIfFresh(id: string): void {
  if (!fresh.delete(id)) return;
  const node = document.querySelector(`.cv-root .world [data-id="${CSS.escape(id)}"]`);
  node?.animate([{ opacity: 0, scale: '0.6' }, { opacity: 1, scale: '1' }], { duration: 550, easing: SPRING });
}

// ---------------------------------------------------------------- items that go, and undo

/** Until this time (performance.now), the frames go to a new place on their spring also for a
 *  move of the whole frame (undo and redo: elements.tsx useFrameSpring). */
export let glideUntil = 0;

/** Undo or redo comes now: frames glide too (call it before the change). */
export function glideFrames(): void {
  if (motionOn()) glideUntil = performance.now() + 500;
}

/** The exit layer of the canvas: copies of items that go fly off there. */
function exitLayer(): HTMLElement | null {
  const world = document.querySelector<HTMLElement>('.cv-root .world-zoom');
  if (!world) return null;
  let layer = world.querySelector<HTMLElement>(':scope > .exit-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'exit-layer';
    world.appendChild(layer);
  }
  return layer;
}

/** Items that go (call it before they are deleted): a copy of each shows the way out.
 *  'poof' (the eraser): it puffs up, turns and shrinks away. 'out' (undo,
 *  redo, Delete): it gets smaller and fades. */
export function exitElements(ids: Iterable<string>, kind: 'poof' | 'out'): void {
  if (!motionOn()) return;
  const layer = exitLayer();
  if (!layer) return;
  for (const id of ids) {
    const sel = `[data-id="${CSS.escape(id)}"], [data-frame-body="${CSS.escape(id)}"]`;
    for (const node of layer.parentElement!.querySelectorAll<HTMLElement>(sel)) {
      if (node.closest('.exit-layer')) continue;
      const copy = node.cloneNode(true) as HTMLElement;
      // Only a picture: nothing in the copy can be found or clicked as the item.
      for (const n of [copy, ...copy.querySelectorAll<HTMLElement>('[data-id], [data-frame-body]')]) {
        n.removeAttribute('data-id');
        n.removeAttribute('data-frame-body');
      }
      copy.classList.remove('erasing');
      layer.appendChild(copy);
      const turn = (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 8);
      const a =
        kind === 'poof'
          ? copy.animate(
              [
                { opacity: 0.55, scale: '0.97', rotate: '0deg', filter: 'blur(0px)' },
                { opacity: 0.85, scale: '1.1', rotate: `${turn / 3}deg`, filter: 'blur(0px)', offset: 0.3 },
                { opacity: 0, scale: '0.15', rotate: `${turn}deg`, filter: 'blur(3px)' },
              ],
              { duration: 420, easing: 'cubic-bezier(0.3, 0, 0.6, 1)' },
            )
          : copy.animate(
              [
                { opacity: 1, scale: '1' },
                { opacity: 0, scale: '0.82' },
              ],
              { duration: 240, easing: 'cubic-bezier(0.4, 0, 1, 1)' },
            );
      a.onfinish = a.oncancel = () => copy.remove();
    }
  }
}

/** Box of an item before a change (world px), to glide from it. */
export interface Was {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Only move, no change of size (arrows: drawn from their ends in a box of 1 px). */
  moveOnly?: boolean;
}

/** Items that undo or redo moved or resized: they glide from where they were (FLIP: the new
 *  place is drawn, an animation starts at the old one). Frames glide on their own spring. */
export function glideFrom(was: Map<string, Was>, now: Map<string, Was>): void {
  if (!motionOn() || !was.size) return;
  for (const [id, a] of was) {
    const b = now.get(id);
    if (!b) continue;
    const dx = a.x + a.w / 2 - (b.x + b.w / 2);
    const dy = a.y + a.h / 2 - (b.y + b.h / 2);
    const sx = b.w > 0 && !b.moveOnly ? a.w / b.w : 1;
    const sy = b.h > 0 && !b.moveOnly ? a.h / b.h : 1;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
    const node = document.querySelector<HTMLElement>(`.cv-root .world [data-id="${CSS.escape(id)}"]:not(.el-frame-label)`);
    node?.animate(
      [
        { translate: `${dx}px ${dy}px`, scale: `${sx} ${sy}` },
        { translate: '0 0', scale: '1 1' },
      ],
      { duration: 480, easing: SPRING },
    );
  }
}
