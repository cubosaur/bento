import type { PointerEvent as ReactPointerEvent } from 'react';
import { HOLD_MS, noClick } from './app';
import { placePlugin } from './plugins';
import { hasKept, share, synced } from './prefs';
import { Signal } from './signal';
import { carry, dropView } from './tabMove';
import { hasTabs } from './tabs';
import { inPage } from './zoom';

/* The tabs of the sidebar put in order where they stand (version 1.116: hold the
 * name of a plugin and drag it, as another way next to the handle in Settings, Plugins). A press
 * that moves drags the tab, and so does one that is held a moment (the tab lifts, so it says that
 * it can be moved); a finger has to hold it first, since a finger that moves scrolls the tabs. A
 * copy follows the pointer and a line shows where the tab lands. A press that did not move is a
 * click, as always. In the Windows app a page that is dragged away from the sidebar goes into a
 * tab (the title bar of a window) or a window of its own (outside of this one: lib/tabMove.ts). Escape, or letting go away from the sidebar, leaves the order as it was.
 * On at first, with a switch at the top of Settings, Plugins. */

const KEY = 'bento.tabs.drag';

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export const tabDrag = new Signal<boolean>(read());

function keep(on: boolean): void {
  tabDrag.set(on);
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* no storage: the choice holds until the page is closed */
  }
}

synced<boolean>({ name: 'plugins.drag', get: () => tabDrag.value, apply: keep, parse: (v) => (typeof v === 'boolean' ? v : undefined), stored: () => hasKept(KEY) });

export function setTabDrag(on: boolean): void {
  keep(on);
  share('plugins.drag');
}

/** A mouse that is held this long lifts the tab, also before it moves. */
const LIFT_MS = 350;
/** Let go farther than this from the sidebar: the tab stays where it was. */
const AWAY = 80;

/** A tab follows a finger now: the tabs do not scroll under it. */
let still = false;

/** The box of the tabs (a ref). The touchmove of React cannot stop a scroll, and a listener that
 *  comes only with the press comes too late. */
export function tabBox(el: HTMLElement | null): (() => void) | undefined {
  if (!el) return;
  const stay = (e: TouchEvent) => still && e.cancelable && e.preventDefault();
  el.addEventListener('touchmove', stay, { passive: false });
  return () => el.removeEventListener('touchmove', stay);
}

/** A press on a tab (`[data-tab]` in `.nav`). `onPlace`: right before the order changes. */
export function startTabDrag(e: ReactPointerEvent<HTMLElement>, id: string, onPlace: () => void): void {
  const tab = e.currentTarget.closest<HTMLElement>('[data-tab]');
  const nav = tab?.closest<HTMLElement>('.nav');
  if (!tabDrag.value || e.button !== 0 || !tab || !nav) return;
  const { pointerId } = e;
  const touch = e.pointerType === 'touch';
  const x0 = e.clientX;
  const y0 = e.clientY;
  // (Measured in pixels of the window, set in the page's: lib/zoom.ts.)
  const box = tab.getBoundingClientRect();
  let x = x0;
  let y = y0;
  let frame = 0;
  let moved = false;
  let ghost: HTMLElement | null = null;
  let line: HTMLElement | null = null;
  /** The tab it lands before (null: last); undefined: it stays where it is. */
  let before: string | null | undefined;
  /** Away from the sidebar, where a tab or a window can be made of it. */
  let away: ReturnType<typeof carry> | null = null;

  const lift = () => {
    window.clearTimeout(timer);
    ghost = tab.cloneNode(true) as HTMLElement;
    ghost.classList.add('nav-ghost');
    ghost.removeAttribute('data-tab');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = `${inPage(box.width)}px`;
    line = document.createElement('div');
    line.className = 'drop-line';
    line.hidden = true;
    document.body.append(ghost, line);
    // (The button may be let go outside of the window.)
    if (hasTabs && !touch) tab.setPointerCapture(pointerId);
    tab.classList.add('dragging');
    document.body.classList.add('dragging-plugin');
    if (touch) {
      still = true;
      if (window.bentoAndroid?.buzz) void window.bentoAndroid.buzz().catch(() => {});
      else navigator.vibrate?.(8);
      noClick();
    }
    follow();
  };
  const timer = window.setTimeout(lift, touch ? HOLD_MS : LIFT_MS);

  const follow = () => {
    if (!ghost || !line) return;
    ghost.style.left = `${inPage(box.left + x - x0)}px`;
    ghost.style.top = `${inPage(box.top + y - y0)}px`;
    const tabs = [...nav.querySelectorAll<HTMLElement>('[data-tab]')];
    const side = nav.getBoundingClientRect();
    const off = hasTabs && !touch && (x > side.right + 8 || x < side.left - 8 || y < side.top - 12);
    if (off) {
      away ??= carry({ title: tab.textContent?.trim() ?? '', icon: tab.querySelector('svg')?.innerHTML ?? '' }, false);
      away.move(x, y);
    } else if (away) {
      away.stop();
      away = null;
    }
    ghost.hidden = off;
    const own = tabs.findIndex((t) => t.dataset.tab === id);
    const middle = box.top + box.height / 2 + y - y0;
    const at = tabs.filter((t) => {
      const b = t.getBoundingClientRect();
      return b.top + b.height / 2 < middle;
    }).length;
    // Its own place is before itself and before the one after it.
    if (off || own < 0 || at === own || at === own + 1 || x > side.right + AWAY || x < side.left - AWAY) {
      before = undefined;
      line.hidden = true;
      return;
    }
    before = tabs[at]?.dataset.tab ?? null;
    const b = (tabs[at] ?? tabs[tabs.length - 1]).getBoundingClientRect();
    const top = Math.max(side.top, Math.min(tabs[at] ? b.top : b.bottom, side.bottom));
    line.hidden = false;
    line.style.left = `${inPage(b.left)}px`;
    line.style.width = `${inPage(b.width)}px`;
    // (Two tabs are 2 px apart, and the line is 2 px high.)
    line.style.top = `${inPage(top) - (tabs[at] ? 2 : 0)}px`;
  };

  /** Near the top or the bottom the tabs scroll while the pointer stays there (a low window). */
  const scroll = () => {
    frame = 0;
    if (!ghost) return;
    const s = nav.getBoundingClientRect();
    const by = y < s.top + 24 ? -6 : y > s.bottom - 24 ? 6 : 0;
    const was = nav.scrollTop;
    nav.scrollTop += by;
    if (!by || nav.scrollTop === was) return;
    follow();
    frame = requestAnimationFrame(scroll);
  };

  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    // The button was let go where the page did not hear it (outside the window).
    if (!touch && ev.buttons === 0) return finish(false);
    x = ev.clientX;
    y = ev.clientY;
    const far = Math.hypot(x - x0, y - y0);
    if (!ghost) {
      // A finger that moves before the tab lifted scrolls.
      if (touch) return far > 8 ? finish(false) : undefined;
      if (far < 5) return;
      lift();
    }
    if (far >= 5) moved = true;
    follow();
    if (!frame) frame = requestAnimationFrame(scroll);
  };

  const finish = (commit: boolean) => {
    window.clearTimeout(timer);
    cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('contextmenu', noMenu, true);
    still = false;
    const to = away?.end();
    away = null;
    if (tab.hasPointerCapture(pointerId)) tab.releasePointerCapture(pointerId);
    if (!ghost) return;
    ghost.remove();
    line?.remove();
    ghost = null;
    tab.classList.remove('dragging');
    document.body.classList.remove('dragging-plugin');
    // A drag that ends on a tab is no click on it. (One that did not move is.)
    if (moved || !commit) {
      const stop = (ev: Event) => ev.stopPropagation();
      window.addEventListener('click', stop, true);
      window.setTimeout(() => window.removeEventListener('click', stop, true), 0);
    }
    if (commit && to) return dropView(id, to);
    if (!commit || before === undefined) return;
    onPlace();
    placePlugin(id, before);
  };
  const up = (ev: PointerEvent) => ev.pointerId === pointerId && finish(true);
  const cancel = (ev: Event) => (!(ev instanceof PointerEvent) || ev.pointerId === pointerId) && finish(false);
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || !ghost) return;
    // (Not also the sidebar that is open over the page.)
    ev.stopPropagation();
    finish(false);
  };
  /** A finger that is held also asks for a menu: here it lifts the tab. */
  const noMenu = (ev: Event) => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('contextmenu', noMenu, true);
}
