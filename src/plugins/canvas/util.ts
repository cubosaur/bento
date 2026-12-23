export { Signal } from '../../lib/signal';

/** A short random id. */
export function randomId(bytes = 12): string {
  let s = '';
  for (const x of crypto.getRandomValues(new Uint8Array(bytes))) s += x.toString(36).padStart(2, '0');
  return s;
}

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** Run fn at most once per animation frame, with the newest arguments. */
export function rafThrottle<A extends unknown[]>(fn: (...args: A) => void): ((...args: A) => void) & { cancel(): void; flush(): void } {
  let raf = 0;
  let last: A | null = null;
  const run = () => {
    raf = 0;
    if (last) {
      const a = last;
      last = null;
      fn(...a);
    }
  };
  const f = (...args: A) => {
    last = args;
    if (!raf) raf = requestAnimationFrame(run);
  };
  f.cancel = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = null;
  };
  f.flush = () => {
    if (raf) cancelAnimationFrame(raf);
    run();
  };
  return f;
}
