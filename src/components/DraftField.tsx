import { useRef, useState } from 'react';

/** The field for the next new thing of a list (a tag, a to-do of a meeting): it works as the
 *  line for the next task of a day does (WeekView: InsertLine). Enter adds what was typed, and
 *  the caller opens the field again for the one after it (stay); a click elsewhere adds it and
 *  closes; an empty Enter, or Escape, closes. onAdd gives false when nothing was added. The
 *  caller gives the field a new key for each new line. */
export function DraftField({ placeholder, label, max = 200, className, onAdd, onClose }: { placeholder: string; label: string; max?: number; className?: string; onAdd: (text: string, stay: boolean) => boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  /** It ends once: the field loses the focus again when the line goes away. */
  const done = useRef(false);
  const end = (stay: boolean) => {
    if (done.current) return;
    done.current = true;
    const added = !!text.trim() && onAdd(text.trim(), stay);
    if (!(added && stay)) onClose();
  };
  return (
    <span className={`name-field${className ? ` ${className}` : ''}`}>
      <input
        autoFocus
        value={text}
        maxLength={max}
        placeholder={placeholder}
        aria-label={label}
        enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => end(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') end(true);
          else if (e.key === 'Escape') {
            e.stopPropagation();
            done.current = true;
            onClose();
          }
        }}
      />
    </span>
  );
}
