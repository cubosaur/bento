import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addDays, DAY_NAMES, DAY_SHORT, daysBetween, fromIso, monthYear, todayIso, weekdayOf } from '../../lib/dates';
import type { PageProps } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import { LockScreen } from './Pin';
import { prefs } from './prefs';
import { waiting } from '../../lib/outbox';
import { blindText, changed, hasText, isBlind, loadWeek, lock, lockNow, readLock, setBlind, setText, shows, textOf, weekLoaded } from './store';

/* The page of the journal: one day on the
 * page, a free text. Over it the seven days of the week to pick from, with a dot under a day
 * that has a text; the week is the one of the head of the page (its arrows, "Journal · Week 49").
 * A day that has not come yet cannot be picked. While the journal is locked, the locked page
 * stands in its place and nothing of it is on the page (Pin.tsx, store.ts). */

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export function JournalView({ start }: PageProps) {
  const state = useSignal(lock);
  const look = useSignal(prefs);
  useSignal(changed);
  useSignal(waiting);
  const [today, setToday] = useState(todayIso);
  /** The day of the week that is picked (0 Monday): the same one in every week, today at first. */
  const [picked, setPicked] = useState(() => weekdayOf(today));
  // The latest day of this week that has come (a week that is still to come has none).
  const last = Math.min(6, daysBetween(start, today));
  const at = Math.min(picked, last);
  const day = at >= 0 ? addDays(start, at) : null;

  // The page shows: the journal does not lock by itself while it does (store.ts), and it asks
  // the server how the lock is (another device may have set a PIN).
  useEffect(() => {
    shows(true);
    void readLock().catch(() => undefined);
    return () => shows(false);
  }, []);

  // The week: read when the journal is open, and again when the window comes back.
  useEffect(() => {
    if (!state.open) return;
    void loadWeek(start);
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      setToday(todayIso());
      void loadWeek(start);
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [start, state.open]);

  // Ctrl+L locks, as the lock in the head of the page does.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'l' || !lock.value.pin || !lock.value.open) return;
      e.preventDefault();
      lockNow();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // The text grows with what is written: the page scrolls, not the field.
  const field = useRef<HTMLTextAreaElement>(null);
  /** No connection, and this week was not read: a text can be written, and joins its day later. */
  const blind = isBlind(start);
  const body = day ? (blind ? blindText(day) : textOf(day)) : '';
  const written = (d: string) => (blind ? !!blindText(d).trim() : hasText(d));
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [body, day, look.font, look.size, state.open]);

  // Before the server said how the lock is, and while it is locked: nothing of the journal.
  if (!state.known && !blind) return <div className="jr" />;
  if (state.pin && !state.open && !blind) return <LockScreen />;

  const ready = blind || weekLoaded(start);
  return (
    <div className="jr">
      <div className="jr-week" role="tablist" aria-label="The days of the week">
        {DAY_SHORT.map((name, i) => {
          const d = addDays(start, i);
          const to = i > last;
          return (
            <button key={d} role="tab" aria-selected={i === at} aria-label={`${DAY_NAMES[i]} ${fromIso(d).getDate()}${written(d) ? ', written' : ''}`} className={`jr-d${i === at ? ' sel' : ''}${d === today ? ' today' : ''}${written(d) ? ' has' : ''}`} disabled={to} onClick={() => setPicked(i)}>
              <small>{name}</small>
              <b>{fromIso(d).getDate()}</b>
              <i />
            </button>
          );
        })}
      </div>
      <div className="jr-page">
        {day && (
          <div className={`jr-col f-${look.font} s-${look.size}`}>
            <span className={`jr-day${day === today ? ' today' : ''}`}>{DAY_NAMES[at]}</span>
            <h2 className="jr-date">
              {fromIso(day).getDate()} {monthYear(day)}
            </h2>
            {blind && <p className="offline-say">You are offline. This joins the day once you are connected.</p>}
            {ready && (
              <textarea
                key={`${day}${blind}`}
                ref={field}
                className="jr-text"
                value={body}
                placeholder="Write here"
                aria-label={`Journal, ${DAY_NAMES[at]} ${fromIso(day).getDate()} ${monthYear(day)}`}
                spellCheck
                rows={3}
                onChange={(e) => (blind ? setBlind : setText)(day, e.target.value)}
                // Escape leaves the field, as in every text of Bento; what was typed stays.
                onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
              />
            )}
            {ready && look.words && body.trim() && (
              <span className="jr-words">
                {words(body)} {words(body) === 1 ? 'word' : 'words'}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
