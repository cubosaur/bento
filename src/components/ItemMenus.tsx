import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { TOUCH_DEVICE } from '../lib/app';
import { inPage, zoom } from '../lib/zoom';
import { Icon } from './Icon';
import { TAG_MENU_W, TagList } from './TagPicker';

/** A menu of the page: under a button (anchor; its right ends meet, or its left ends with
 *  align "left"), or where the pointer was (at, a right click). It stays inside the window, and
 *  closes on a click outside it and on Escape. A menu that is opened from inside it (the
 *  right-click menu of one of its rows) is not outside it: it comes later in the page. */
export function Floating({ anchor, at, align, width, grow, className, measure, onClose, children }: { anchor?: HTMLElement; at?: { x: number; y: number }; align?: 'left'; width: number; grow?: boolean; className?: string; measure?: unknown; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPlace] = useState<CSSProperties>({ left: -9999, top: 0 });

  // Placed again when what is in it gets taller or shorter (Custom of a repeat, the list of tags).
  useLayoutEffect(() => {
    const place = () => {
      // In pixels of the window (lib/zoom.ts): the menu is placed by them, and set in the page's.
      const z = zoom();
      const h = (ref.current?.offsetHeight ?? 200) * z;
      // A menu that grows with its rows (grow): as wide as it is now.
      const w = (grow ? (ref.current?.offsetWidth ?? width) : width) * z;
      const setPos = (p: { left: number; top: number }) => setPlace({ left: inPage(p.left), top: inPage(p.top) });
      const maxLeft = window.innerWidth - w - 8;
      const maxTop = Math.max(8, window.innerHeight - h - 8);
      if (anchor) {
        const a = anchor.getBoundingClientRect();
        const left = Math.max(8, Math.min(align === 'left' ? a.left : a.right - w, maxLeft));
        const below = a.bottom + 6 + h <= window.innerHeight - 8;
        setPos(below || a.top < h + 14 ? { left, top: Math.min(a.bottom + 6, maxTop) } : { left, top: a.top - 6 - h });
      } else if (at) setPos({ left: Math.max(8, Math.min(at.x, maxLeft)), top: Math.max(8, Math.min(at.y, maxTop)) });
    };
    place();
    // On a phone the keyboard makes the window shorter: the menu stays inside it.
    if (TOUCH_DEVICE) window.addEventListener('resize', place);
    const watch = ref.current && typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    if (ref.current) watch?.observe(ref.current);
    return () => {
      window.removeEventListener('resize', place);
      watch?.disconnect();
    };
  }, [anchor, at, align, width, grow, measure]);

  useEffect(() => {
    /** A menu that was opened after this one, from inside it. */
    const later = (el: Element | null | undefined) => !!el && !!ref.current && el !== ref.current && !!(ref.current.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    const outside = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!ref.current?.contains(t) && !anchor?.contains(t) && !later(t.closest?.('[data-popover]'))) onClose();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // The menu on top closes first.
      if (later([...document.querySelectorAll('[data-popover]')].pop())) return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div ref={ref} className={`menu panel ${className ?? ''}`} data-popover role="menu" style={grow ? { ...pos, width: 'max-content', minWidth: width, maxWidth: 'calc(100vw / var(--zoom, 1) - 16px)' } : { ...pos, width, minWidth: 0 }}>
      {children}
    </div>,
    document.body,
  );
}

/** One choice of a menu, or a line between two groups. `key`: what it is now, at the right (the
 *  menu grows so that it never runs into the label). `sub`: a list of its own, shown in the same
 *  menu with a way back (Participation). `tags`: the list of tags, the same way (Tag, 1.39).
 *  `dot`: a round dot of this colour where the icon stands (null: an empty ring, no colour).
 *  `slide`: a number, set by a slider under the label; the menu stays open (how often a routine
 *  is done in a week). */
export type Choice = { icon: string; label: string; key?: ReactNode; danger?: boolean; disabled?: boolean; onPick?: () => void; sub?: Choice[]; tags?: { current: string | null; onPick: (id: string | null) => void }; dot?: string | null; slide?: { min: number; max: number; value: number; onChange: (n: number) => void } } | 'sep';

/** The right-click menu of a thing that needs only a list of choices (a tag, a note, a to-do of
 *  a meeting, a row in Settings). Where it opens: useMenuAt in lib/app.ts. It is as wide as its
 *  longest row needs. `anchor`: under (or over) this button instead of where the pointer was. */
export function RowMenu({ at, anchor, choices, width = 216, title, onClose }: { at?: { x: number; y: number }; anchor?: HTMLElement; choices: (Choice | false | null | undefined)[]; width?: number; title?: string; onClose: () => void }) {
  /** The choice whose own list shows. */
  const [open, setOpen] = useState<number | null>(null);
  const sub = open !== null ? choices[open] : null;
  const inner = sub && sub !== 'sep' && (sub.sub || sub.tags) ? sub : null;
  const list = inner?.sub ?? choices;
  const tags = inner?.tags;
  return (
    <Floating at={at} anchor={anchor} width={tags ? TAG_MENU_W : width} grow className={`item-menu${tags ? ' tag-menu' : ''}`} measure={open} onClose={onClose}>
      {/* How many things the menu is for (several are picked), as the menu of a task says it. */}
      {title && !inner && <div className="menu-title menu-count">{title}</div>}
      {inner && (
        <button className="menu-back" onClick={() => setOpen(null)} aria-label={`Back from ${inner.label}`}>
          <Icon name="left" size={14} />
          <span className="label">{inner.label}</span>
        </button>
      )}
      {tags && (
        <TagList
          current={tags.current}
          onPick={(id) => {
            onClose();
            tags.onPick(id);
          }}
        />
      )}
      {!tags && list.map((c, i) =>
        !c ? null : c === 'sep' ? (
          <div key={i} className="sep" />
        ) : c.slide ? (
          <label key={`${open ?? ''}:${i}`} className="menu-slide">
            <span className="menu-slide-head">
              <Icon name={c.icon} size={15} />
              <span className="label">{c.label}</span>
              {c.key && <span className="key">{c.key}</span>}
            </span>
            <input
              type="range"
              className="slider"
              min={c.slide.min}
              max={c.slide.max}
              value={c.slide.value}
              aria-label={c.label}
              aria-valuetext={typeof c.key === 'string' ? c.key : undefined}
              style={{ '--at': (c.slide.value - c.slide.min) / (c.slide.max - c.slide.min) } as CSSProperties}
              onChange={(e) => c.slide!.onChange(Number(e.target.value))}
            />
          </label>
        ) : (
          <button
            key={`${open ?? ''}:${i}`}
            role="menuitem"
            className={c.danger ? 'danger' : undefined}
            disabled={c.disabled}
            aria-haspopup={c.sub || c.tags ? 'menu' : undefined}
            onClick={() => {
              if (c.sub || c.tags) {
                setOpen(i);
                return;
              }
              onClose();
              c.onPick?.();
            }}
          >
            {c.dot !== undefined ? (
              <i className={`menu-dot${c.dot ? '' : ' none'}`} style={c.dot ? ({ '--c': c.dot } as CSSProperties) : undefined} />
            ) : (
              <Icon name={c.icon} size={15} />
            )}
            <span className="label">{c.label}</span>
            {c.key && <span className="key">{c.key}</span>}
            {(c.sub || c.tags) && <Icon name="right" size={13} />}
          </button>
        ),
      )}
    </Floating>
  );
}

