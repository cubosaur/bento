// The five fonts of the texts on a canvas. The .woff2 files come with Bento
// (Fontsource packages, SIL OFL 1.1): no font server, the same in the browser and in the apps.
// fonts.css loads with the part of Canvas only, and a font only when a text needs it.

import './fonts.css';
import { Signal } from './util';

export interface FontDef {
  label: string;
  /** What the font is for (tooltip). */
  job: string;
  family: string;
  /** Axis values (Shantell Sans: its Informal style). */
  variation?: string;
}

export const FONTS: Record<string, FontDef> = {
  geist: { label: 'Geist', job: 'Default text', family: "'Geist Variable', 'Segoe UI', system-ui, sans-serif" },
  bricolage: { label: 'Bricolage Grotesque', job: 'Titles', family: "'Bricolage Grotesque Variable', 'Segoe UI', system-ui, sans-serif" },
  shantell: { label: 'Shantell Sans', job: 'Handwriting', family: "'Shantell Sans Variable', 'Segoe UI', system-ui, sans-serif", variation: '"INFM" 100' },
  literata: { label: 'Literata', job: 'Serif', family: "'Literata Variable', Georgia, serif" },
  sofia: { label: 'Sofia Sans Condensed', job: 'Narrow labels', family: "'Sofia Sans Condensed Variable', 'Segoe UI', system-ui, sans-serif" },
};
export const FONT_KEYS = Object.keys(FONTS);
/** Font of new texts and notes (until you pick another one). */
export const DEFAULT_FONT = 'geist';

export function fontDef(key: string | undefined): FontDef {
  return FONTS[key ?? ''] ?? FONTS[DEFAULT_FONT];
}

/** CSS of the font of an element. */
export function fontStyle(key: string | undefined): React.CSSProperties {
  const f = fontDef(key);
  return { fontFamily: f.family, fontVariationSettings: f.variation };
}

/** CSS font shorthand (canvas 2D, document.fonts). */
export function cssFont(key: string | undefined, bold: boolean | undefined, px: number): string {
  return `${bold ? 700 : 400} ${px}px ${fontDef(key).family}`;
}

/** Load a font with the parts for the characters of `text`. Resolves when it is ready (or
 *  when it cannot load: then the browser uses the fallback). */
export function loadFont(key: string | undefined, bold: boolean | undefined, text: string): Promise<void> {
  return document.fonts.load(cssFont(key, bold, 16), text || 'A').then(
    () => undefined,
    () => undefined,
  );
}

/** true when the font is ready for all characters of `text`. */
export function fontReady(key: string | undefined, text: string): boolean {
  return document.fonts.check(cssFont(key, false, 16), text || 'A');
}

/** Goes up by one each time the browser finishes to load fonts: text sizes measured
 *  before can be out of date. */
export const fontsVersion = new Signal(0);
document.fonts.addEventListener('loadingdone', () => fontsVersion.set(fontsVersion.value + 1));
