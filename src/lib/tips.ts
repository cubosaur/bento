import { inPage, zoom } from './zoom';
/** The tips of Bento: the text of a `title` shows in a small panel in the look of the menus, not
 *  in the tip of the browser or of Windows. Everywhere: a `title` that gets on the page is moved
 *  to `data-tip` at once, so the tip of the system has nothing to show. Write `title` as always.
 *
 *  A tip can be a picture: an element with a `title` that has a hidden `.tip-art` in it shows what
 *  is in that one, and its `title` is the name of the picture (components/SettingsKit.tsx: Choice). */

const DELAY_MS = 420;
/** After a tip showed, the next one comes at once for this long (moving along a tool bar). */
const WARM_MS = 500;

export function initTips(): void {
  if (typeof MutationObserver !== 'function') return;
  const tip = document.createElement('div');
  tip.className = 'tip panel';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);

  let target: HTMLElement | null = null;
  let timer = 0;
  let warmUntil = 0;
  /** What was just clicked: its tip stays away until the pointer has left it. */
  let quiet: HTMLElement | null = null;

  const take = (el: Element) => {
    const text = el.getAttribute('title');
    if (text === null) return;
    el.removeAttribute('title');
    if (text) el.setAttribute('data-tip', text);
    else el.removeAttribute('data-tip');
    // Something that only has a picture keeps a name for a screen reader, updated when title changes.
    const ownAria = el.hasAttribute('data-tip-aria');
    if (text && (ownAria || (!el.hasAttribute('aria-label') && !el.textContent?.trim()))) {
      el.setAttribute('aria-label', text);
      el.setAttribute('data-tip-aria', '');
    } else if (!text && ownAria) {
      el.removeAttribute('aria-label');
      el.removeAttribute('data-tip-aria');
    }
  };
  const sweep = (root: Element) => {
    if (root.hasAttribute('title')) take(root);
    for (const el of root.querySelectorAll('[title]')) take(el);
  };

  const place = () => {
    if (!target) return;
    const a = target.getBoundingClientRect();
    // (In pixels of the window: lib/zoom.ts.)
    const w = tip.offsetWidth * zoom();
    const h = tip.offsetHeight * zoom();
    const left = Math.max(8, Math.min(a.left + a.width / 2 - w / 2, window.innerWidth - w - 8));
    const below = a.bottom + 8 + h <= window.innerHeight - 8;
    const top = below ? a.bottom + 8 : Math.max(8, a.top - 8 - h);
    tip.style.left = `${inPage(left)}px`;
    tip.style.top = `${inPage(top)}px`;
    tip.dataset.side = below ? 'below' : 'above';
  };
  const show = () => {
    const text = target?.isConnected ? target.getAttribute('data-tip') : null;
    if (!text) return hide();
    const art = target?.querySelector(':scope > .tip-art');
    tip.classList.toggle('art', !!art);
    if (art) {
      tip.replaceChildren(...[...art.childNodes].map((n) => n.cloneNode(true)));
      tip.setAttribute('aria-label', text);
    } else {
      tip.textContent = text;
      tip.removeAttribute('aria-label');
    }
    tip.hidden = false;
    place();
  };
  const hide = () => {
    window.clearTimeout(timer);
    if (!tip.hidden) warmUntil = Date.now() + WARM_MS;
    tip.hidden = true;
    target = null;
  };

  new MutationObserver((changes) => {
    for (const c of changes) {
      if (c.type === 'attributes') {
        take(c.target as Element);
        // The text under the pointer changed (a button that was clicked): the tip follows.
        if (c.target === target && !tip.hidden) show();
      } else for (const node of c.addedNodes) if (node instanceof Element) sweep(node);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
  sweep(document.documentElement);

  document.addEventListener(
    'pointerover',
    (e) => {
      if (e.pointerType === 'touch') return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-tip]') ?? null;
      // (Also when it was left for a place without a tip.)
      if (el !== quiet) quiet = null;
      if (el === target) return;
      hide();
      if (!el || el === quiet) return;
      target = el;
      timer = window.setTimeout(show, Date.now() < warmUntil ? 60 : DELAY_MS);
    },
    true,
  );
  document.addEventListener('pointerleave', hide);
  // A click, a key, a turn of the wheel: the tip goes.
  window.addEventListener(
    'pointerdown',
    (e) => {
      quiet = (e.target as Element | null)?.closest?.<HTMLElement>('[data-tip]') ?? null;
      hide();
    },
    { capture: true, passive: true },
  );
  for (const type of ['keydown', 'wheel', 'scroll'] as const) window.addEventListener(type, hide, { capture: true, passive: true });
  window.addEventListener('blur', hide);
}
