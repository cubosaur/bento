/* The colours of a canvas: fixed ones, no colour picker. An element keeps the key, so a colour can
 * change later. White, grey and yellow follow the look of Bento (app.css: --ink-…): near-black, a
 * darker grey and a darker yellow on the light one. */

export const INK: Record<string, string> = {
  white: 'var(--ink-white)',
  grey: 'var(--ink-grey)',
  red: '#ff5a4e',
  orange: '#f29d49',
  yellow: 'var(--ink-yellow)',
  green: '#4cc38a',
  blue: '#5b9dff',
  pink: '#f06ba8',
};

/** Paper: the notes look the same on both looks. */
export const STICKY: Record<string, { bg: string; fg: string }> = {
  yellow: { bg: '#f4d35e', fg: '#2b2410' },
  pink: { bg: '#f2a0c4', fg: '#3a1426' },
  green: { bg: '#9bd3ae', fg: '#10301c' },
  blue: { bg: '#9cc3f5', fg: '#0f2340' },
  orange: { bg: '#f7b27a', fg: '#3a1f08' },
  grey: { bg: '#c9c4bc', fg: '#26231f' },
};

export const INK_KEYS = Object.keys(INK);
export const STICKY_KEYS = Object.keys(STICKY);

export interface Width {
  px: number;
  label: string;
}

/** Line widths of shapes, in px on the screen at the zoom when it is set. */
export const WIDTHS: readonly Width[] = [
  { px: 2, label: 'Thin' },
  { px: 4, label: 'Medium' },
  { px: 8, label: 'Thick' },
];

/** Line widths of the pen. */
export const PEN_WIDTHS: readonly Width[] = [
  { px: 4, label: 'Thin' },
  { px: 8, label: 'Medium' },
  { px: 14, label: 'Thick' },
];

export const widthsOf = (type: 'pen' | 'shape'): readonly Width[] => (type === 'pen' ? PEN_WIDTHS : WIDTHS);

/** The width nearest to a width of px on the screen. */
export function nearestWidth(px: number, list: readonly Width[]): number {
  let best = 0;
  list.forEach((w, i) => {
    if (Math.abs(Math.log(w.px / px)) < Math.abs(Math.log(list[best].px / px))) best = i;
  });
  return best;
}

const mix = (a: string, b: string, part: number) => `color-mix(in srgb, ${a} ${part}%, ${b})`;

/** Frames: the ink colours, but much quieter, so that a frame does not take the eye from what is
 *  in it. */
export function frameColors(key: string | undefined): { bg: string; border: string; label: string; swatch: string } {
  if (!key || key === 'grey' || !INK[key]) return { bg: 'var(--cv-frame)', border: 'var(--cv-frame-line)', label: 'var(--gbd)', swatch: 'var(--g55)' };
  const c = INK[key];
  return { bg: mix(c, 'var(--canvas)', 10), border: mix(c, 'var(--canvas)', 32), label: mix(c, 'var(--gd6)', 55), swatch: mix(c, 'var(--canvas)', 50) };
}

export const ink = (key: string | undefined): string => INK[key ?? ''] ?? INK.white;
export const tint = (key: string | undefined): string => mix(ink(key), 'transparent', 20);
export const sticky = (key: string | undefined): { bg: string; fg: string } => STICKY[key ?? ''] ?? STICKY.yellow;

/** The name of a colour, for a tip. */
export const colorName = (key: string): string => key[0].toUpperCase() + key.slice(1);
