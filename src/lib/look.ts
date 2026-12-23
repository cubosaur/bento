import { hasKept, share, synced } from './prefs';
import { Signal, toast } from './signal';
import { setZoom } from './zoom';

/* Accessibility (Settings, version 1.23): less motion and more contrast. Each follows the
 * setting of the system until the person picks one here; the choice is one for all devices since
 * 1.114 (lib/prefs.ts), and kept on this device too (index.html reads it before the first paint).
 *
 * Motion: how Bento answers what you do (styles/motion.css) is on while <html> has data-motion.
 * Without it nothing springs or slides; data-calm says the same to the loading screen
 * (index.html reads the choice itself, before this program is there).
 * Contrast: <html data-contrast="more"> makes text and lines stand out more (styles/app.css).
 *
 * The theme (Settings, Appearance, 1.58): light or dark, or as the device is set (System, at
 * first). <html data-theme> is 'light' or 'dark' (index.html sets it before the first paint);
 * the light look has the warm colours of Claude's light look (styles/app.css).
 *
 * The text size (Settings, Appearance, 1.115): Small, Standard,
 * Large, Larger (90, 100, 115, 130%), and Ctrl + , Ctrl − and Ctrl 0 anywhere. Everything grows
 * together, as with the zoom of a browser: CSS zoom on <html> (lib/zoom.ts says what that means
 * for the code that measures). One for all devices too, and kept on the device under
 * `bento.size`, which index.html reads before the first paint.
 *
 * A new tab (Settings, Appearance, 2.4; the Windows app): how the pages to pick from show in it
 * (views/NewTab.tsx). One for all devices too. */

export type MotionPref = 'system' | 'reduce' | 'full';
export type ContrastPref = 'system' | 'more' | 'standard';
export type ThemePref = 'system' | 'light' | 'dark';
export type NewTabLook = 'icons' | 'cards' | 'pages';

/** index.html reads this key too. */
const MOTION_KEY = 'bento.motion';
const CONTRAST_KEY = 'bento.contrast';
/** index.html reads this key too. */
const THEME_KEY = 'bento.theme';
const NEW_TAB_KEY = 'bento.newtab';
const NEW_TAB_LOOKS: NewTabLook[] = ['icons', 'cards', 'pages'];

function kept<T extends string>(key: string, allowed: readonly T[]): T {
  try {
    const value = localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : allowed[0];
  } catch {
    return allowed[0];
  }
}

function keep(key: string, value: string): void {
  try {
    if (value === 'system') localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* no storage: the choice holds until the page is closed */
  }
}

export const motionPref = new Signal<MotionPref>(kept(MOTION_KEY, ['system', 'reduce', 'full']));
export const contrastPref = new Signal<ContrastPref>(kept(CONTRAST_KEY, ['system', 'more', 'standard']));
export const themePref = new Signal<ThemePref>(kept(THEME_KEY, ['system', 'light', 'dark']));
export const newTabLook = new Signal<NewTabLook>(kept(NEW_TAB_KEY, NEW_TAB_LOOKS));
/** The look that shows now (the dots of the canvas follow it). */
export const TEXT_SIZES = [90, 100, 115, 130] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
/** index.html reads this key too. */
const SIZE_KEY = 'bento.size';
const sizeOf = (v: unknown): TextSize | undefined => TEXT_SIZES.find((s) => s === v);

function keptSize(): TextSize {
  try {
    return sizeOf(Number(localStorage.getItem(SIZE_KEY))) ?? 100;
  } catch {
    return 100;
  }
}

export const textSize = new Signal<TextSize>(keptSize());
export const theme = new Signal<'light' | 'dark'>(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

const media = (query: string) => (typeof matchMedia === 'function' ? matchMedia(query) : null);
const systemCalm = media('(prefers-reduced-motion: reduce)');
const systemContrast = media('(prefers-contrast: more)');
const systemLight = media('(prefers-color-scheme: light)');

/** The icons of the bars of the phone (the clock, the battery): dark on the light look. Android
 *  app 1.58 and later; an older app keeps them light. */
function tellBars(): void {
  void window.bentoAndroid?.bars?.(theme.value === 'light')?.catch(() => {});
}

function apply(): void {
  const root = document.documentElement;
  const calm = motionPref.value === 'reduce' || (motionPref.value === 'system' && !!systemCalm?.matches);
  root.toggleAttribute('data-motion', !calm);
  root.toggleAttribute('data-calm', calm);
  const more = contrastPref.value === 'more' || (contrastPref.value === 'system' && !!systemContrast?.matches);
  if (more) root.setAttribute('data-contrast', 'more');
  else root.removeAttribute('data-contrast');
  const light = themePref.value === 'light' || (themePref.value === 'system' && !!systemLight?.matches);
  const now = light ? 'light' : 'dark';
  root.setAttribute('data-theme', now);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', now);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f3f1ea' : '#1b1b1b');
  theme.set(now);
  setZoom(textSize.value / 100);
  tellBars();
}

/** Before the first paint (main.tsx), and whenever the system changes its setting. */
export function initLook(): void {
  apply();
  systemCalm?.addEventListener('change', apply);
  systemContrast?.addEventListener('change', apply);
  systemLight?.addEventListener('change', apply);
  // The phone may have set its bars anew while Bento was away.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tellBars();
  });
}

/** Each choice is a setting of all devices (lib/prefs.ts): what another device picked comes here. */
function look<T extends string>(name: string, key: string, pref: Signal<T>, allowed: readonly T[]): (value: T) => void {
  const set = (value: T) => {
    keep(key, value);
    pref.set(value);
    apply();
  };
  synced<T>({ name, get: () => pref.value, apply: set, parse: (v) => allowed.find((a) => a === v), stored: () => hasKept(key) });
  return (value) => {
    set(value);
    share(name);
  };
}

export const setMotion = look<MotionPref>('look.motion', MOTION_KEY, motionPref, ['system', 'reduce', 'full']);
export const setContrast = look<ContrastPref>('look.contrast', CONTRAST_KEY, contrastPref, ['system', 'more', 'standard']);
export const setTheme = look<ThemePref>('look.theme', THEME_KEY, themePref, ['system', 'light', 'dark']);
export const setNewTabLook = look<NewTabLook>('look.newTab', NEW_TAB_KEY, newTabLook, NEW_TAB_LOOKS);

function keepSize(value: TextSize): void {
  try {
    if (value === 100) localStorage.removeItem(SIZE_KEY);
    else localStorage.setItem(SIZE_KEY, String(value));
  } catch {
    /* no storage: the choice holds until the page is closed */
  }
  textSize.set(value);
  setZoom(value / 100);
}

synced<TextSize>({ name: 'look.size', get: () => textSize.value, apply: keepSize, parse: sizeOf, stored: () => hasKept(SIZE_KEY) });

export function setTextSize(value: TextSize): void {
  keepSize(value);
  share('look.size');
}

/** Ctrl + (one size larger), Ctrl − (smaller), Ctrl 0 (Standard), and the toast that says the
 *  size (each press takes the place of the one before). */
export function stepTextSize(step: 1 | -1 | 0): void {
  const at = TEXT_SIZES.indexOf(textSize.value);
  const next = step === 0 ? 100 : TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, at + step))];
  if (next !== textSize.value) setTextSize(next);
  toast('Text size', false, { strong: `${next}%`, kind: 'text-size', ms: 2000 });
}

/** Nothing should move now (the canvas asks before it glides somewhere). */
export const calm = (): boolean => !document.documentElement.hasAttribute('data-motion');
