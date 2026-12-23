import { useEffect, useRef, useState } from 'react';
import { addDays, DAY_SHORT, fromIso, longDate, mondayOf, monthYear, parseDate, shortDate, todayIso, toIso } from '../lib/dates';
import { Icon } from './Icon';
import { Floating } from './ItemMenus';

/** A month to pick a day from, in the look of Bento (not the calendar of the system, which
 *  looks different on every PC and browser). `min`: the days before it cannot be picked. */
export function DatePick({ value, min, onPick, onClear, clearLabel = 'Clear' }: { value: string | null; min?: string; onPick: (day: string) => void; onClear?: () => void; clearLabel?: string }) {
  const today = todayIso();
  const firstOf = (day: string) => `${day.slice(0, 7)}-01`;
  const [month, setMonth] = useState(() => firstOf(value ?? today));
  // Another day comes from outside (typed in the field): its month shows.
  useEffect(() => {
    if (value) setMonth(firstOf(value));
  }, [value]);

  const step = (by: number) => {
    const d = fromIso(month);
    d.setMonth(d.getMonth() + by);
    setMonth(toIso(d));
  };
  const first = mondayOf(month);
  // Six weeks, so the panel keeps its height from month to month.
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));

  return (
    // The pointer does not take the focus from the field the calendar belongs to.
    <div className="dp" onMouseDown={(e) => e.preventDefault()} onWheel={(e) => step(e.deltaY > 0 ? 1 : -1)}>
      <div className="dp-head">
        <span className="dp-month">{monthYear(month)}</span>
        <button type="button" className="dp-nav" aria-label="Earlier month" title="Earlier month" onClick={() => step(-1)}>
          <Icon name="left" size={14} />
        </button>
        <button type="button" className="dp-nav" aria-label="Later month" title="Later month" onClick={() => step(1)}>
          <Icon name="right" size={14} />
        </button>
      </div>
      <div className="dp-grid">
        {DAY_SHORT.map((name) => (
          <span key={name} className="dp-wd">
            {name.slice(0, 2)}
          </span>
        ))}
        {days.map((day) => (
          <button
            type="button"
            key={day}
            className={`dp-day${day.slice(0, 7) === month.slice(0, 7) ? '' : ' out'}${day === today ? ' today' : ''}${day === value ? ' on' : ''}`}
            disabled={!!min && day < min}
            aria-label={longDate(day)}
            aria-pressed={day === value}
            onClick={() => onPick(day)}
          >
            {fromIso(day).getDate()}
          </button>
        ))}
      </div>
      <div className="dp-foot">
        {onClear && (
          <button type="button" className="dp-link" onClick={onClear}>
            {clearLabel}
          </button>
        )}
        <span className="grow" />
        <button type="button" className="dp-link" disabled={!!min && today < min} onClick={() => onPick(today)}>
          Today
        </button>
      </div>
    </div>
  );
}

/** A date: a field to type in ("20/11/2026", also "20/11" or "20"), with the month of DatePick
 *  under it while it has the focus. `clearable`: the field can be empty (no date). `inline`: the
 *  month opens in the flow under the field, not in a panel of its own (inside a menu). */
export function DateField({ value, onChange, min, label, title, className = 'field', clearable, clearLabel, inline }: { value: string | null; onChange: (day: string | null) => void; min?: string; label: string; title?: string; className?: string; clearable?: boolean; clearLabel?: string; inline?: boolean }) {
  const show = (day: string | null) => (day ? shortDate(day) : '');
  const [text, setText] = useState(show(value));
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => setText(show(value)), [value]);

  const commit = () => {
    const typed = text.trim();
    const day = typed ? parseDate(typed, value ?? todayIso()) : null;
    if (!typed && clearable) {
      if (value) onChange(null);
    } else if (day && (!min || day >= min) && day !== value) onChange(day);
    else setText(show(value));
  };
  const pick = (day: string | null) => {
    setOpen(false);
    if (day !== value) onChange(day);
    else setText(show(value));
  };
  const month = <DatePick value={value} min={min} onPick={pick} onClear={clearable ? () => pick(null) : undefined} clearLabel={clearLabel} />;

  return (
    <>
      <input
        ref={field}
        className={`${className} date-field`}
        value={text}
        inputMode="numeric"
        maxLength={10}
        placeholder={clearable ? (clearLabel ?? 'No date') : 'dd/mm/yyyy'}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={title}
        autoComplete="off"
        onFocus={(e) => {
          e.currentTarget.select();
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          commit();
          setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
            setOpen(false);
          } else if (e.key === 'Escape' && open) {
            e.stopPropagation();
            setText(show(value));
            setOpen(false);
          }
        }}
      />
      {open &&
        (inline ? (
          <div className="dp-inline">{month}</div>
        ) : (
          <Floating anchor={field.current ?? undefined} align="left" width={252} className="date-pop" onClose={() => setOpen(false)}>
            {month}
          </Floating>
        ))}
    </>
  );
}
