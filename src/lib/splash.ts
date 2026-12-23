/** The loading screen of index.html (#splash): it shows before the app is there. The app sets how
 *  far the start is, and takes the screen away when the week is on the page.
 *
 *  The steps: 40% the page came (in the Windows app the bar of its own start page ends at 38%),
 *  60% the app runs, 80% Bento knows who you are and has your tags, 100% the week is on the page.
 *  Between two steps the bar creeps on and the text goes through the lines of its step, so the
 *  screen never stands still. (With a copy on this device the steps pass in a moment.) */

declare global {
  interface Window {
    /** The timer of the first lines, started by index.html. */
    __splashLines?: number;
  }
}

const root = () => document.getElementById('splash');
let gone = false;
let lines = 0;
let creep = 0;

/** A line of the text takes this long. */
const LINE_MS = 1300;

function say(el: HTMLElement, text: string): void {
  const label = el.querySelector<HTMLElement>('.splash-label');
  if (!label || label.textContent === text) return;
  label.textContent = text;
  // The new line comes in softly.
  label.classList.remove('swap');
  void label.offsetWidth;
  label.classList.add('swap');
}

/** A step of the start: the bar goes to `percent` and then creeps on towards `creepTo`; the text
 *  goes through `texts` (and stays on the last one). */
export function splashStep(percent: number, texts: string[] = [], creepTo = percent): void {
  const el = root();
  if (!el || gone) return;
  window.clearInterval(window.__splashLines);
  window.clearInterval(lines);
  window.clearTimeout(creep);
  const fill = el.querySelector<HTMLElement>('.splash-fill');
  if (fill) {
    fill.classList.add('set');
    fill.style.transition = '';
    fill.style.width = `${percent}%`;
    if (creepTo > percent) {
      creep = window.setTimeout(() => {
        fill.style.transition = 'width 9s cubic-bezier(0.15, 0.6, 0.3, 1)';
        fill.style.width = `${creepTo}%`;
      }, 480);
    }
  }
  if (!texts.length) return;
  say(el, texts[0]);
  let n = 0;
  lines = window.setInterval(() => {
    if (n < texts.length - 1) say(el, texts[++n]);
  }, LINE_MS);
}

/** The app is on the page: the loading screen goes under the title bar, so the window buttons work. */
export function splashUnderBar(): void {
  root()?.classList.add('under-bar');
}

/** The week is there (or the start failed and a message says so): the bar fills and the screen fades. */
export function splashDone(): void {
  const el = root();
  if (!el || gone) return;
  splashStep(100);
  gone = true;
  el.classList.add('done');
  window.setTimeout(() => el.remove(), 600);
}
