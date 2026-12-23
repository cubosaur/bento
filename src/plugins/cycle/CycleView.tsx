import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { RowMenu, type Choice } from '../../components/ItemMenus';
import { LockPage } from '../../components/PinLock';
import { addDays, DAY_NAMES, DAY_SHORT, daysBetween, fromIso, mondayOf, monthName, monthYear, todayIso, weekdayOf } from '../../lib/dates';
import type { PageProps } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import { undoChoice } from '../../lib/undo';
import { waiting } from '../../lib/outbox';
import { addMonths, blindDay, changed, dayOf as dayRead, est, isBlind, loadRange, lock, markBlind, month, monthOf, rangeLoaded, readState, setDay as setRead, settings, type Day } from './store';

/* The page of Health: a month of days. A day is red when it was a period day,
 * violet when it had a migraine, and half of each when both; a day that is likely a period day
 * has a dashed frame (the estimate of the server). A click on a day opens its menu: Period and
 * Migraine, each with a tick. Today has both as switches next to the month, with the few numbers:
 * the next period, the length of a cycle and of a period, the migraines of the month.
 * While Health is locked, the locked page stands in its place (components/PinLock.tsx). */

/** The month always has six weeks: it does not jump, and the start of the next month shows. */
const DAYS = 42;

const shortDay = (day: string) => `${DAY_SHORT[weekdayOf(day)]} ${fromIso(day).getDate()} ${monthName(day).slice(0, 3)}`;

/** "in ~26 days": how far the period that is likely is from today. */
function inDays(today: string, next: string): string {
  const n = daysBetween(today, next);
  if (n === 0) return 'today';
  const days = `~${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}`;
  return n > 0 ? `in ${days}` : `${days} late`;
}

export function CycleView({ mobile }: PageProps) {
  const state = useSignal(lock.state);
  const set = useSignal(settings);
  const first = useSignal(month);
  useSignal(changed);
  const { away } = useSignal(waiting);
  /** Today, read again when the window comes back (a window in the tray lives for days). */
  const [today, setToday] = useState(todayIso);
  const from = mondayOf(first);
  const to = addDays(from, DAYS - 1);
  /** The day whose menu shows, and where. */
  const [menu, setMenu] = useState<{ day: string; x: number; y: number } | null>(null);

  // The page shows: Health does not lock by itself while it does, and it asks the server how the
  // lock and the settings are (another device may have changed them).
  useEffect(() => {
    lock.shows(true);
    void readState().catch(() => undefined);
    return () => lock.shows(false);
  }, []);

  /** No connection, and these days were not read: a day can be marked, and joins the rest later. */
  const blind = isBlind(from, to);
  const dayOf = blind ? blindDay : dayRead;
  const setDay = (day: string, change: Partial<Day>) => (blind ? markBlind(day, change.period !== undefined ? 'period' : 'migraine') : setRead(day, change));
  const missing = !rangeLoaded(from, to);

  // The month: read when Health is open, and again when the window comes back.
  useEffect(() => {
    if (!state.open || away) return;
    void loadRange(from, to);
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      setToday(todayIso());
      void loadRange(from, to);
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [from, to, state.open, away, missing]);

  // Ctrl+L locks; Ctrl+← and Ctrl+→ change the month, Ctrl+. is this month (as the weeks of the
  // other pages; not while typing or in a dialog).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.dialog-backdrop')) return;
      if (e.key.toLowerCase() === 'l' && lock.state.value.pin && lock.state.value.open) lock.lockNow();
      else if (e.key === 'ArrowLeft') month.set(addMonths(month.value, -1));
      else if (e.key === 'ArrowRight') month.set(addMonths(month.value, 1));
      else if (e.key === '.') month.set(monthOf(todayIso()));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // A phone: a swipe to the side changes the month, as it changes the week on the other pages.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !mobile) return;
    let at: { x: number; y: number; t: number } | null = null;
    const down = (e: TouchEvent) => {
      const free = e.touches.length === 1 && !(e.target as HTMLElement).closest('input, [data-popover]');
      at = free ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp } : null;
    };
    const up = (e: TouchEvent) => {
      const a = at;
      at = null;
      const end = e.changedTouches[0];
      if (!a || !end || e.timeStamp - a.t > 600) return;
      const dx = end.clientX - a.x;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(end.clientY - a.y) * 2.5 || document.querySelector('[data-popover], .dialog-backdrop')) return;
      month.set(addMonths(month.value, dx < 0 ? 1 : -1));
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchend', up, { passive: true });
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchend', up);
    };
  }, [mobile, state.open, state.known]);

  // Before the server said how the lock is, and while it is locked: nothing of Health.
  if (!state.known && !blind) return <div className="cy" />;
  if (state.pin && !state.open && !blind) {
    return (
      <LockPage
        lock={lock}
        veil={
          <div className="cy-veil" aria-hidden="true">
            {Array.from({ length: DAYS }, (_, i) => (
              <i key={i} />
            ))}
          </div>
        }
      />
    );
  }

  const e = set.period && !blind ? est() : null;
  const likely = new Set(e?.likely ?? []);
  const here = dayOf(today);
  const cycleDay = e?.start && e.start <= today ? daysBetween(e.start, today) + 1 : 0;
  /** The migraine days of the month that shows. */
  let migraines = 0;
  for (let i = 0; i < DAYS; i++) {
    const day = addDays(from, i);
    if (day.slice(0, 7) === first.slice(0, 7) && dayOf(day).migraine) migraines++;
  }

  const tick = <Icon name="check" size={14} />;
  const choices = (day: string): (Choice | false)[] => {
    const d = dayOf(day);
    return [
      set.period && { icon: 'water', label: 'Period', key: d.period ? tick : undefined, onPick: () => setDay(day, { period: !d.period }) },
      set.migraine && { icon: 'bolt', label: 'Migraine', key: d.migraine ? tick : undefined, onPick: () => setDay(day, { migraine: !d.migraine }) },
      !blind && 'sep',
      !blind && undoChoice(),
    ];
  };

  return (
    <div className="cy" ref={box}>
      <div className="cy-main">
        {/* A phone: the next period over the month. */}
        {mobile && e?.next && (
          <div className="cy-sum">
            <b>Next period {shortDay(e.next)}</b>
            <span>{inDays(today, e.next)}</span>
          </div>
        )}
        <div className="cy-grid" role="grid" aria-label={monthYear(first)}>
          {DAY_SHORT.map((name) => (
            <span key={name} className="cy-h">
              {name}
            </span>
          ))}
          {Array.from({ length: DAYS }, (_, i) => {
            const day = addDays(from, i);
            const d = dayOf(day);
            const p = set.period && d.period;
            const m = set.migraine && d.migraine;
            const soon = !p && likely.has(day);
            const cls = ['cy-d', day.slice(0, 7) !== first.slice(0, 7) && 'out', p && 'p', m && 'm', soon && 'likely', day === today && 'today', menu?.day === day && 'open'].filter(Boolean).join(' ');
            return (
              <button
                key={day}
                className={cls}
                // A day that has not come yet has neither.
                disabled={day > today}
                aria-label={`${DAY_NAMES[weekdayOf(day)]} ${fromIso(day).getDate()} ${monthName(day)}${p ? ', period' : soon ? ', period is likely' : ''}${m ? ', migraine' : ''}`}
                onClick={(ev) => {
                  const r = ev.currentTarget.getBoundingClientRect();
                  setMenu({ day, x: r.left + 10, y: r.bottom - 8 });
                }}
                onContextMenu={(ev) => {
                  // The same menu where the pointer is. (Taken: not the menu of an empty place, App.tsx.)
                  ev.preventDefault();
                  (ev.nativeEvent as MouseEvent & { bentoMenu?: boolean }).bentoMenu = true;
                  setMenu({ day, x: ev.clientX, y: ev.clientY });
                }}
              >
                <b>{fromIso(day).getDate()}</b>
              </button>
            );
          })}
        </div>
      </div>

      <aside className="cy-rail">
        {blind && <p className="offline-say">You are offline. What you mark joins the rest once you are connected.</p>}
        <div>
          <span className="cy-cap today">{DAY_NAMES[weekdayOf(today)]}</span>
          <small>
            {fromIso(today).getDate()} {monthName(today)}
            {cycleDay ? ` · cycle day ${cycleDay}` : ''}
          </small>
          <div className="cy-togs">
            {set.period && (
              <label className="cy-tog">
                <span className="cy-ic per">
                  <Icon name="water" />
                </span>
                <span>Period</span>
                <input className="switch" type="checkbox" checked={here.period} onChange={(ev) => setDay(today, { period: ev.target.checked })} />
              </label>
            )}
            {set.migraine && (
              <label className="cy-tog">
                <span className="cy-ic mig">
                  <Icon name="bolt" />
                </span>
                <span>Migraine</span>
                <input className="switch" type="checkbox" checked={here.migraine} onChange={(ev) => setDay(today, { migraine: ev.target.checked })} />
              </label>
            )}
          </div>
        </div>
        {!mobile && e?.next && (
          <div>
            <span className="cy-cap">Next period</span>
            <b>{shortDay(e.next)}</b>
            <small>{inDays(today, e.next)}</small>
          </div>
        )}
        {e && (
          <div className="cy-two">
            <span>
              <span className="cy-cap">Cycle</span>
              <b>{e.cycle} days</b>
            </span>
            <span>
              <span className="cy-cap">Period</span>
              <b>
                {e.period} {e.period === 1 ? 'day' : 'days'}
              </b>
            </span>
          </div>
        )}
        {set.migraine && !blind && (
          <div>
            <span className="cy-cap">Migraines</span>
            <b>
              {migraines} {first === monthOf(today) ? 'this month' : `in ${monthName(first)}`}
            </b>
          </div>
        )}
      </aside>

      {menu && <RowMenu at={{ x: menu.x, y: menu.y }} width={190} onClose={() => setMenu(null)} choices={choices(menu.day)} />}
    </div>
  );
}
