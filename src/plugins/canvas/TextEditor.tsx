// Write the text of a text, a note, a shape, or the name of a frame, in its place.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasElement } from './model';
import type { Editor } from './editor';
import { rotationStyle } from './elements';
import { fontStyle, fontsVersion } from './fonts';
import { useSignal } from '../../lib/signal';
import { undoKey } from '../../lib/undo';
import type { Session } from './doc';
import { useStoreVersion } from './hooks';
import { ink, sticky } from './palette';
import { STICKY_LINE, STICKY_PAD, stickyFontSize } from './stickyText';

export function TextEditor({ editor, session }: { editor: Editor; session: Session }) {
  const id = useSignal(editor.editing);
  useStoreVersion(session);
  const el = id ? session.store.get(id) : undefined;
  if (!id || !el) return null;
  return <Field key={id} editor={editor} el={el} />;
}

function Field({ editor, el }: { editor: Editor; el: CanvasElement }) {
  const initial = el.type === 'frame' ? el.name : 'text' in el ? (el.text ?? '') : '';
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(value);
  // Sticky notes: a font that loads later makes a new text size.
  useSignal(fontsVersion);

  useEffect(() => {
    const t = ref.current;
    if (!t) return;
    // No scroll: the canvas places the field; a scroll would move the whole page.
    t.focus({ preventScroll: true });
    t.select();
  }, []);

  // A text: its box follows the field while you type (the selection grows with it).
  useEffect(() => {
    const t = ref.current;
    if (!t || el.type !== 'text' || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => editor.fitEditingText(el.id, t.offsetWidth, t.offsetHeight));
    ro.observe(t);
    return () => ro.disconnect();
  }, [editor, el.id, el.type]);

  // The text goes to the canvas while it is typed (so it is saved), and at the end.
  const push = useMemo(
    () => (v: string) => {
      latest.current = v;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => editor.setText(el.id, v), 150);
    },
    [editor, el.id],
  );
  // However the field is left (a click on the canvas, Escape, another page): what was typed last is
  // in the canvas before its step of Undo ends.
  useEffect(() => {
    const typed = () => {
      clearTimeout(timer.current);
      editor.setText(el.id, latest.current);
    };
    editor.typed = typed;
    return () => {
      if (editor.typed !== typed) return;
      typed();
      editor.typed = null;
    };
  }, []);

  const common = {
    ref,
    value,
    'data-editor': true,
    spellCheck: true,
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => {
      setValue(e.target.value);
      push(e.target.value);
    },
    onBlur: () => editor.commitEditing(),
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey || el.type === 'frame'))) {
        e.preventDefault();
        ref.current?.blur();
      } else if (undoKey(e.nativeEvent) === 'undo' && e.currentTarget.value === initial) {
        // Nothing is typed (any more): the field has nothing to take back, so the canvas does.
        e.preventDefault();
        editor.undoEditing();
      }
    },
  };
  const base: React.CSSProperties = {
    position: 'absolute',
    margin: 0,
    border: 0,
    outline: 'none',
    resize: 'none',
    background: 'transparent',
    // Each field sets its font below (longhands only: React warns on a mix with `font`).
    fontFamily: 'inherit',
    fontSize: 'inherit',
    fontWeight: 'inherit',
    fontStyle: 'inherit',
    lineHeight: 'inherit',
    overflow: 'hidden',
    zIndex: 5,
  };

  if (el.type === 'frame') {
    const fs = 12 / Math.min(1, editor.camera.value.z);
    return (
      <input
        {...common}
        style={{ ...base, left: el.x, top: el.y - fs * 1.6, width: Math.max(el.w, 120), fontSize: fs, fontWeight: 600, color: 'var(--text)', background: 'var(--canvas)', padding: 0 }}
      />
    );
  }
  if (el.type === 'text') {
    return (
      <textarea
        {...common}
        style={{
          ...base,
          left: el.x,
          top: el.y,
          minWidth: el.size,
          width: el.autoW === false ? el.w : undefined,
          fontSize: el.size,
          ...fontStyle(el.font),
          lineHeight: 1.25,
          color: ink(el.color),
          fontWeight: el.bold ? 700 : 400,
          textAlign: el.align ?? 'left',
          padding: 0,
          whiteSpace: el.autoW === false ? 'pre-wrap' : 'pre',
          fieldSizing: 'content',
          ...rotationStyle(el),
        } as React.CSSProperties}
      />
    );
  }
  if (el.type === 'sticky') {
    // The text in the centre of the note, at the size that fits (the same as StickyView).
    const c = sticky(el.color);
    return (
      <div
        data-editor
        className="sticky-edit"
        style={{ left: el.x, top: el.y, width: el.w, height: el.h, padding: Math.min(el.w, el.h) * STICKY_PAD, ...rotationStyle(el) }}
        onPointerDown={(e) => {
          // A click on the note outside the text keeps the text field open.
          e.stopPropagation();
          if (e.target === e.currentTarget) {
            e.preventDefault();
            ref.current?.focus({ preventScroll: true });
          }
        }}
      >
        <textarea
          {...common}
          rows={1}
          style={{
            ...base,
            position: 'relative',
            width: '100%',
            maxHeight: '100%',
            padding: 0,
            textAlign: 'center',
            fontSize: stickyFontSize(value, el.w, el.h, el.font),
            ...fontStyle(el.font),
            lineHeight: STICKY_LINE,
            color: c.fg,
            fieldSizing: 'content',
          } as React.CSSProperties}
        />
      </div>
    );
  }
  if (el.type === 'shape') {
    return (
      <textarea
        {...common}
        style={{
          ...base,
          left: el.x + 8,
          top: el.y + el.h / 2 - 14,
          width: Math.max(20, el.w - 16),
          height: Math.max(28, el.h / 2),
          textAlign: 'center',
          fontSize: 18,
          ...fontStyle(undefined),
          color: el.fill === 'solid' ? 'var(--cv-on-ink)' : ink(el.color),
          padding: 0,
          // Turn around the centre of the shape (the field is 8 px in, at half height).
          ...(el.r ? { transform: `rotate(${el.r}deg)`, transformOrigin: `${el.w / 2 - 8}px 14px` } : undefined),
        }}
      />
    );
  }
  return null;
}
