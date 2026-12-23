import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { Signal } from './signal';
import { inPage } from './zoom';

/** The address of the person who is signed in. */
export const email = new Signal('');

/** A small list or panel that hangs from a button: a press outside it or Esc closes it. */
export function usePopover<T extends HTMLElement = HTMLDivElement>(): { open: boolean; setOpen: (v: boolean) => void; ref: RefObject<T | null> } {
  const [open, setOpen] = useState(false);
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (!ref.current?.contains(target) && !target.closest('[data-popover]')) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  return { open, setOpen, ref };
}

/** True while the window fits a media query. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const read = () => setOn(mq.matches);
    read();
    mq.addEventListener('change', read);
    return () => mq.removeEventListener('change', read);
  }, [query]);
  return on;
}

/** True on a window as narrow as a phone. */
export const useMobile = (): boolean => useMedia('(max-width: 760px)');

/** A phone or a tablet: a finger is its first pointer. (A PC with a touch screen is not one.)
 *  A narrow window on it is a phone (App.tsx: one bar at the top); on a PC it stays a window. */
export const TOUCH_DEVICE = typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));

/** On a touch device, true while the soft keyboard is up: tracked once from page start so views
 *  mounted after the keyboard is already open (e.g. KeysBar from the Android New note widget)
 *  still know the full height of each viewport width. */
export const keyboardUp = new Signal(false);
if (TOUCH_DEVICE && typeof window !== 'undefined') {
  const tall = new Map<number, number>();
  const vv = window.visualViewport;
  const read = () => {
    const max = Math.max(tall.get(window.innerWidth) ?? 0, window.innerHeight);
    tall.set(window.innerWidth, max);
    // (Times the scale: a page made larger with two fingers shows less of itself, without a keyboard.)
    const seen = vv ? vv.height * vv.scale : window.innerHeight;
    keyboardUp.set(window.innerHeight < max - 140 || seen < window.innerHeight - 140);
  };
  read();
  window.addEventListener('resize', read);
  vv?.addEventListener('resize', read);
}

/** Today at the top of a list of days that scrolls (the days of the week, the calendar as a list
 *  on a phone or in a narrow window; 1.75): the days before it are a scroll up. The rows grow a
 *  moment later (the meetings and events come from the server) and would push today down, so it
 *  stays at the top for a little while, or until the person scrolls or presses (a finger, the
 *  wheel, a key). Gives the function that stops it. A list with no today, or one that is shorter
 *  than its box, does not move. */
export function pinToday(box: HTMLElement, rows: string, today: string): () => void {
  const row = box.querySelector<HTMLElement>(today);
  if (!row) return () => {};
  const pin = () => {
    box.scrollTop += inPage(row.getBoundingClientRect().top - box.getBoundingClientRect().top);
  };
  pin();
  const watch = new ResizeObserver(pin);
  watch.observe(box);
  box.querySelectorAll(rows).forEach((r) => watch.observe(r));
  const taken = ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const;
  const stop = () => {
    watch.disconnect();
    window.clearTimeout(timer);
    for (const t of taken) box.removeEventListener(t, stop);
  };
  const timer = window.setTimeout(stop, 2500);
  for (const t of taken) box.addEventListener(t, stop, { passive: true });
  return stop;
}

/** The page has the whole window: the sidebar and its first line step aside (App.tsx).
 *  Who turns it on turns it off when it goes (the canvas: Tab). */
export const pageAlone = new Signal(false);

/** A finger held this long on a thing opens its menu. */
export const HOLD_MS = 480;
/** The event already opened the menu of something inside (a to-do in a note): not this one too. */
type Taken = Event & { bentoMenu?: boolean };

/** The finger that opened a menu lifts: no click comes of it. Where the window ends the menu stands
 *  under the finger, and that click would pick the choice there. */
export function noClick(): void {
  const end = (e: TouchEvent) => {
    if (e.type === 'touchend' && e.cancelable) e.preventDefault();
    window.removeEventListener('touchend', end, true);
    window.removeEventListener('touchcancel', end, true);
  };
  window.addEventListener('touchend', end, { capture: true, passive: false });
  window.addEventListener('touchcancel', end, true);
}

/** The menu of a thing: a right click on it, or a finger held on it, says where the menu opens
 *  (`at`). Spread `bind` on the element; show the menu while `at` is there (RowMenu in
 *  components/ItemMenus.tsx). The menu of the thing inside wins over the one around it. */
export function useMenuAt(): {
  at: { x: number; y: number } | null;
  close: () => void;
  bind: {
    onContextMenu: (e: ReactMouseEvent) => void;
    onPointerDown: (e: ReactPointerEvent) => void;
    onPointerMove: (e: ReactPointerEvent) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
    onClickCapture: (e: ReactMouseEvent) => void;
  };
} {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  /** A finger that is held on the thing, and whether its menu opened (the tap that follows is not a click). */
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const held = useRef(false);
  /** The thing under the finger: while the finger is on it the phone does not select its text
   *  (app.css: [data-holding]). An attribute, not a class: React writes the classes. */
  const under = useRef<HTMLElement | null>(null);
  const letGo = () => {
    under.current?.removeAttribute('data-holding');
    under.current = null;
  };
  const endHold = () => {
    window.clearTimeout(hold.current?.timer);
    hold.current = null;
  };
  useEffect(
    () => () => {
      endHold();
      letGo();
    },
    [],
  );
  return {
    at,
    close: () => setAt(null),
    bind: {
      onContextMenu: (e) => {
        const native = e.nativeEvent as Taken;
        // Not in a menu of Bento that is open. (The menu of the system never shows: App.tsx.)
        if (native.bentoMenu || (e.target as HTMLElement).closest('[data-popover]')) return;
        native.bentoMenu = true;
        e.preventDefault();
        // A finger: the hold below opens the menu (some phones also send this, some do not).
        if (held.current || hold.current) return;
        setAt({ x: e.clientX, y: e.clientY });
      },
      onPointerDown: (e) => {
        const native = e.nativeEvent as Taken;
        held.current = false;
        // Not from a field or a button inside the thing (the thing itself may be a button: an event).
        const inner = (e.target as HTMLElement).closest('input, textarea, [contenteditable="true"], button, .grip, .pl-grip, [data-popover]');
        if (e.pointerType !== 'touch' || native.bentoMenu || (inner && inner !== e.currentTarget)) return;
        native.bentoMenu = true;
        const x = e.clientX;
        const y = e.clientY;
        endHold();
        letGo();
        under.current = e.currentTarget as HTMLElement;
        under.current.setAttribute('data-holding', '');
        hold.current = {
          x,
          y,
          timer: window.setTimeout(() => {
            hold.current = null;
            held.current = true;
            // The Android app buzzes itself (1.47); a browser may.
            if (window.bentoAndroid?.buzz) void window.bentoAndroid.buzz().catch(() => {});
            else navigator.vibrate?.(8);
            // (Should the phone have picked a word before the menu came.)
            window.getSelection()?.removeAllRanges();
            // A little under the finger, so the finger does not hide the first choice.
            setAt({ x: x - 12, y: y + 14 });
            noClick();
          }, HOLD_MS),
        };
      },
      onPointerMove: (e) => {
        // The finger moves: it scrolls the page.
        if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 8) {
          endHold();
          letGo();
        }
      },
      onPointerUp: () => {
        endHold();
        letGo();
        // Some phones send no click after a long hold: the next tap is a tap again.
        if (held.current) window.setTimeout(() => (held.current = false), 400);
      },
      onPointerCancel: () => {
        endHold();
        letGo();
      },
      onClickCapture: (e) => {
        // The finger that opened the menu lifts: not a click on the thing. (A click in the menu
        // itself also comes by here: the menu is a child of the thing for React.)
        if (!held.current) return;
        held.current = false;
        if ((e.target as HTMLElement).closest('[data-popover]')) return;
        e.stopPropagation();
        e.preventDefault();
      },
    },
  };
}
