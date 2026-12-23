import type { PointerEvent as ReactPointerEvent } from 'react';
import { desktop } from './desktop';
import { addTabs, newTab, orderTab, strip, tabOver, tabSlot, tabToOther, tabToWindow, tellOver, viewInWindow, viewToOther, WINDOW } from './tabs';
import { inPage } from './zoom';

/* A tab that is dragged (the Windows app): to another place in its title bar, into the title bar of
 * another window of Bento, or anywhere else for a window of its own. The same for the page of a
 * plugin that is dragged out of the sidebar (lib/tabDrag.ts). A card follows the pointer: inside of
 * this window the page draws it, outside the app does (desktop/src-tauri/src/tabs.rs), which also
 * says which window is there. A line shows where the tab lands. */

type Target = { kind: 'own'; x: number } | { kind: 'other'; label: string; x: number } | { kind: 'desk'; at: [number, number] } | null;

/** What is carried and where it would land. `body`: let go over the page of this window it gets a
 *  window of its own too (a tab); else nothing happens there (a page of the sidebar). */
export function carry(what: { title: string; icon: string }, body: boolean) {
  let ghost: HTMLElement | null = null;
  let target: Target = null;
  let told: string | null = null;
  let asking = false;
  let next: [number, number] | null = null;
  let done = false;
  const light = document.documentElement.dataset.theme === 'light';
  const bar = document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 36;

  const tell = (label: string | null, x: number) => {
    if (told && told !== label) tellOver(told, null);
    if (label) tellOver(label, x);
    told = label;
  };
  const note = () => (target?.kind === 'desk' ? 'New window' : target ? 'New tab' : '');

  /** The card in this window. */
  const draw = (x: number, y: number) => {
    if (!ghost) {
      ghost = document.createElement('div');
      ghost.className = 'tab-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.innerHTML = '<span><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></svg><b></b></span><small></small>';
      ghost.querySelector('svg')!.innerHTML = what.icon;
      ghost.querySelector('b')!.textContent = what.title;
      document.body.append(ghost);
    }
    ghost.hidden = false;
    ghost.querySelector('small')!.textContent = note();
    ghost.style.left = `${inPage(x) - 60}px`;
    ghost.style.top = `${inPage(y) - 16}px`;
  };

  const ask = async (): Promise<void> => {
    if (asking || !next || done) return;
    asking = true;
    const [x, y] = next;
    next = null;
    const r = devicePixelRatio;
    const card = { title: what.title, icon: what.icon, note: note() || 'New window', light };
    const over = await desktop?.tabOver?.(x * r, y * r, card).catch(() => null);
    asking = false;
    if (done) return;
    // (Back in this window meanwhile.)
    if (target?.kind === 'own' || !outside(x, y)) return void ask();
    target = over && over.label !== WINDOW && over.y >= 0 && over.y < 38 ? { kind: 'other', label: over.label, x: over.x } : { kind: 'desk', at: [x * r, y * r] };
    tell(target.kind === 'other' ? target.label : null, target.kind === 'other' ? target.x : 0);
    void ask();
  };
  const outside = (x: number, y: number) => x < 0 || y < 0 || x > innerWidth || y > innerHeight;

  return {
    move(x: number, y: number): void {
      if (outside(x, y)) {
        if (target?.kind === 'own') target = null;
        if (ghost) ghost.hidden = true;
        tabOver.set(null);
        next = [x, y];
        void ask();
        return;
      }
      if (next || told || !ghost || ghost.hidden) {
        next = null;
        void desktop?.tabEnd?.().catch(() => undefined);
      }
      tell(null, 0);
      target = y < bar ? { kind: 'own', x } : body ? { kind: 'desk', at: [x * devicePixelRatio, y * devicePixelRatio] } : null;
      tabOver.set(target?.kind === 'own' ? x : null);
      draw(x, y);
    },
    /** Let go: where. */
    end(): Target {
      this.stop();
      return target;
    },
    stop(): void {
      done = true;
      ghost?.remove();
      ghost = null;
      tabOver.set(null);
      tell(null, 0);
      void desktop?.tabEnd?.().catch(() => undefined);
    },
  };
}

/** The page of a plugin was dragged out of the sidebar and let go. */
export function dropView(view: string, to: Target): void {
  if (to?.kind === 'own') addTabs([newTab(view)], tabSlot(to.x));
  else if (to?.kind === 'other') viewToOther(view, to.label, to.x);
  else if (to) viewInWindow(view, to.at);
}

/** A press on a tab of the title bar (not the only one: that one moves the window). */
export function startTabMove(e: ReactPointerEvent<HTMLElement>, id: string, title: string): void {
  if (e.button !== 0 || strip.value.tabs.length < 2) return;
  const el = e.currentTarget;
  const { pointerId, clientX: x0, clientY: y0 } = e;
  let held: ReturnType<typeof carry> | null = null;
  // (The button may be let go outside of the window.)
  el.setPointerCapture(pointerId);
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    if (!held) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      held = carry({ title, icon: el.querySelector('svg')?.innerHTML ?? '' }, true);
      el.classList.add('lift');
      document.body.classList.add('dragging-plugin');
    }
    held.move(ev.clientX, ev.clientY);
  };
  const finish = (commit: boolean) => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key, true);
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    el.classList.remove('lift');
    document.body.classList.remove('dragging-plugin');
    const to = held?.end();
    held = null;
    if (!commit || !to) return;
    if (to.kind === 'own') orderTab(id, tabSlot(to.x));
    else if (to.kind === 'other') tabToOther(id, to.label, to.x);
    else void tabToWindow(id, to.at);
  };
  const up = (ev: PointerEvent) => ev.pointerId === pointerId && finish(true);
  const cancel = () => finish(false);
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || !held) return;
    ev.stopPropagation();
    finish(false);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', key, true);
}
