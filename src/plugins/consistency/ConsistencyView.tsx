import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { DraftField } from '../../components/DraftField';
import { Icon } from '../../components/Icon';
import { RowMenu, type Choice } from '../../components/ItemMenus';
import { useMenuAt } from '../../lib/app';
import { addDays, DAY_NAMES, DAY_SHORT, daysBetween, fromIso, longDate, mondayOf, monthName, todayIso, weekdayOf } from '../../lib/dates';
import type { PageProps } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import { undoChoice } from '../../lib/undo';
import { Line } from './Line';
import { firstDay, summary } from './stats';
import { addRoutine, changeRoutine, data, deleteRoutine, doneIn, listOf, load, marksOf, MOST_TIMES, moveRoutine, setMark, state, type Cadence, type Data, type Routine } from './store';
import { inPage } from '../../lib/zoom';

/* The page of Consistency: the week as
 * seven day rings, a card for each routine (its ring, and under a daily one its last days as a chain)
 * under Daily, Weekly and Monthly, and at the bottom the line of Consistency with the streak.
 * The week is the one of the head of the page; a click on a ring shows that day, and the cards are
 * then for it (a day that has not come cannot be picked). A routine is done or not: nothing is
 * measured here (numbers and graphs are for another plugin). The ring of a
 * card takes the colour of its group when the routine is ticked on that day: green for a daily one,
 * orange for a weekly one, blue for a monthly one; no tags here.
 * No counts of days on the cards or at the top ("0 days" only puts people off). */

const CADENCES: Cadence[] = ['day', 'week', 'month'];
const NEW: Record<Cadence, string> = { day: 'New daily routine', week: 'New weekly routine', month: 'New monthly routine' };
/** The three streaks of the panel, in the colours of their groups. */
const RUNS = [
  { kind: 'day', name: 'Days', one: 'day', many: 'days' },
  { kind: 'week', name: 'Weeks', one: 'week', many: 'weeks' },
  { kind: 'month', name: 'Months', one: 'month', many: 'months' },
] as const;
/** How many days the chain of a card shows. */
const CHAIN = 14;
/** How often a weekly or a monthly routine is done. */
const frequency = (r: Routine) => `${r.times === 1 ? 'Once' : r.times === 2 ? 'Twice' : `${r.times} times`} a ${r.cadence}`;

/** A ring that closes: the part `value` (0 to 1) of it. One whole circle everywhere, also for a
 *  routine of several times a week (no ring in pieces). */
function Ring({ size, width, value, children }: { size: number; width: number; value: number; children?: React.ReactNode }) {
  const r = (size - width) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="cs-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="off" cx={size / 2} cy={size / 2} r={r} strokeWidth={width} />
        <circle className={`on${value <= 0 ? ' none' : ''}`} cx={size / 2} cy={size / 2} r={r} strokeWidth={width} strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, value))} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      {children && <span className="cs-in">{children}</span>}
    </span>
  );
}

/** The last days of a daily routine, from the first one it was there, as round dots: full when it was
 *  done, nothing, a rest day, and today as a ring until it is ticked. They end today, or at the day
 *  that is picked when that one is further back. (A weekly or a monthly one has none.) */
function Chain({ d, r, today, day }: { d: Data; r: Routine; today: string; day: string }) {
  const marks = marksOf(d, r.id);
  const from = firstDay(r.first, marks);
  const back = (end: string) => {
    const links: { key: string; cls: string }[] = [];
    for (let at = end; links.length < CHAIN && at >= from; at = addDays(at, -1)) {
      const mark = marks.get(at);
      links.unshift({ key: at, cls: mark === 1 ? 'l-full' : mark === 2 ? 'l-rest' : at === today ? 'l-now' : 'l-none' });
    }
    return links;
  };
  let links = back(today);
  if (day >= from && !links.some((l) => l.key === day)) links = back(day);
  return (
    <span className="cs-chain" aria-hidden="true">
      {links.map((l) => (
        <i key={l.key} className={`${l.cls}${l.key === day && day !== today ? ' at' : ''}`}>
          {l.cls === 'l-rest' && <Icon name="moon" size={11} />}
        </i>
      ))}
    </span>
  );
}

/** The name of a routine while it is changed: Enter and a click elsewhere keep it, Escape does not. */
function NameField({ value, onDone }: { value: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const end = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(keep && text.trim() ? text.trim() : null);
  };
  return (
    <span className="name-field">
      <input
        autoFocus
        value={text}
        maxLength={120}
        aria-label="Name of the routine"
        enterKeyHint="done"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => end(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') end(true);
          else if (e.key === 'Escape') {
            e.stopPropagation();
            end(false);
          }
        }}
      />
    </span>
  );
}

/** A card that is dragged: where the pointer is, and where it would land: in this group, before or
 *  after this card (null: the group has no card yet). */
interface Drag {
  id: string;
  x: number;
  y: number;
  at: { cadence: Cadence; id: string | null; after: boolean } | null;
}

export function ConsistencyView({ start }: PageProps) {
  const d = useSignal(data);
  const now = useSignal(state);
  const [today, setToday] = useState(todayIso);
  /** The day of the week that is picked (0 Monday): the same one in every week, and today when the
   *  page opens, when it comes back to this week and when a new day begins. */
  const [picked, setPicked] = useState(() => weekdayOf(today));
  useEffect(() => {
    if (start === mondayOf(today)) setPicked(weekdayOf(today));
  }, [start, today]);
  // The latest day of this week that has come (a week that is still to come has none).
  const last = Math.min(6, daysBetween(start, today));
  const day = last >= 0 ? addDays(start, Math.min(picked, last)) : null;
  /** The dashed card that takes the name of a new routine (n: a new field for each one). */
  const [draft, setDraft] = useState<{ cadence: Cadence; n: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The menu of a routine (a right click on its card, or a finger held on it). */
  const menu = useMenuAt();
  const menuFor = useRef<string | null>(null);
  const menuOpen = useRef(false);
  menuOpen.current = !!menu.at;

  // Read when the page opens and when the window comes back; a page that stays open sees the day change.
  useEffect(() => {
    void load();
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      setToday(todayIso());
      void load();
    };
    const timer = window.setInterval(() => setToday(todayIso()), 60_000);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);

  const sum = useMemo(() => summary(d, today, start), [d, today, start]);

  // ---- the order and the group, by a drag: a card lands before or after another one, in its own
  // group or in another. A mouse drags the card at once; a finger scrolls the page, and drags the
  // card once it was held on it: its menu opens, and goes when the finger moves on (as the icons of
  // a phone do; there is no handle).
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  /** A drag just ended: the click that follows it is not a click on the card. */
  const justDragged = useRef(false);
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    // The finger that holds a card drags it: the page does not scroll under it, and letting go is
    // no swipe to another week. (Not through React: its touchmove cannot stop the scroll.)
    const still = (e: TouchEvent) => (dragRef.current || menuOpen.current) && e.cancelable && e.preventDefault();
    const end = (e: TouchEvent) => justDragged.current && e.stopPropagation();
    el.addEventListener('touchmove', still, { passive: false });
    el.addEventListener('touchend', end);
    return () => {
      el.removeEventListener('touchmove', still);
      el.removeEventListener('touchend', end);
    };
  }, [now]);
  const startDrag = (e: ReactPointerEvent, r: Routine) => {
    if (e.button !== 0) return;
    const { pointerId } = e;
    const touch = e.pointerType === 'touch';
    const page = (e.currentTarget as HTMLElement).closest<HTMLElement>('.listv')!;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let x = x0;
    let y = y0;
    let frame = 0;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!touch && ev.buttons === 0) return finish(false);
      if (!dragRef.current) {
        const far = Math.hypot(ev.clientX - x0, ev.clientY - y0);
        // A finger that moves before its menu came scrolls.
        if (touch && !menuOpen.current) return far > 8 ? finish(false) : undefined;
        if (far < (touch ? 10 : 5)) return;
        if (touch) menu.close();
      }
      x = ev.clientX;
      y = ev.clientY;
      find();
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    /** Near the top or the bottom the page scrolls while the pointer stays there. */
    const scroll = () => {
      frame = 0;
      const s = page.getBoundingClientRect();
      const by = y < s.top + 40 ? -10 : y > s.bottom - 40 ? 10 : 0;
      const was = page.scrollTop;
      page.scrollTop += by;
      if (!by || page.scrollTop === was) return;
      find();
      frame = requestAnimationFrame(scroll);
    };
    const find = () => {
      // The group at the pointer (or a little off it), and in it the card that is nearest: first by its
      // row, then in the row. The dashed line of a group is no place to land.
      const off = (el: HTMLElement) => {
        const b = el.getBoundingClientRect();
        return { b, dx: Math.max(b.left - x, 0, x - b.right), dy: Math.max(b.top - y, 0, y - b.bottom) };
      };
      let at: Drag['at'] = null;
      let group: HTMLElement | null = null;
      let near = 60;
      for (const el of page.querySelectorAll<HTMLElement>('.cs-group')) {
        const { dx, dy } = off(el);
        if (Math.hypot(dx, dy) >= near) continue;
        near = Math.hypot(dx, dy);
        group = el;
      }
      if (group) {
        const cadence = group.dataset.cadence as Cadence;
        at = { cadence, id: null, after: false };
        let best = Infinity;
        for (const el of group.querySelectorAll<HTMLElement>('[data-routine]')) {
          const { b, dx, dy } = off(el);
          if (dy * 1e4 + dx >= best) continue;
          best = dy * 1e4 + dx;
          const id = el.dataset.routine!;
          at = id === r.id ? null : { cadence, id, after: x > b.left + b.width / 2 };
        }
      }
      dragRef.current = { id: r.id, x, y, at };
      setDrag(dragRef.current);
    };
    const finish = (commit: boolean) => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', onKey, true);
      const to = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!to) return;
      justDragged.current = true;
      window.setTimeout(() => (justDragged.current = false), 0);
      if (!commit || !to.at) return;
      const { cadence, id, after } = to.at;
      const list = listOf(data.value, cadence).filter((x) => x.id !== r.id);
      moveRoutine(r.id, cadence, after ? (list[list.findIndex((x) => x.id === id) + 1]?.id ?? null) : id);
    };
    const up = (ev: PointerEvent) => ev.pointerId === pointerId && finish(true);
    const cancel = (ev: Event) => (!(ev instanceof PointerEvent) || ev.pointerId === pointerId) && finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !dragRef.current) return;
      ev.stopPropagation();
      finish(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', onKey, true);
  };

  if (now === 'loading') return <div className="listv" />;
  if (now === 'error') {
    return (
      <div className="listv">
        <div className="listv-in">
          <div className="empty-state panel">
            <p>The routines could not be read: no connection.</p>
            <button className="btn" onClick={() => void load()}>
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  const card = (r: Routine, i: number, day: string) => {
    // The ring of a daily one is empty, or full and green. The ring of a weekly or a monthly one is as
    // full as its week or month ("2/3" stands in it, also "0/3"), in a light
    // grey, and green when it was ticked on this day or is done for its week or month.
    const mark = marksOf(d, r.id).get(day);
    const ticked = mark === 1;
    const done = doneIn(d, r, day).length;
    const green = ticked || (r.cadence !== 'day' && done >= r.times);
    const inside = (
      <>
        <span className="cs-tap" title={renaming === r.id ? undefined : ticked ? 'Mark not done' : 'Mark as done'}>
          <Ring size={42} width={5} value={r.cadence === 'day' ? (ticked ? 1 : 0) : done / r.times}>
            {r.cadence !== 'day' ? <b key={done}>{`${done}/${r.times}`}</b> : ticked ? <Icon name="check" size={17} /> : mark === 2 && <Icon name="moon" size={15} />}
          </Ring>
        </span>
        {renaming === r.id ? (
          <NameField
            value={r.name}
            onDone={(name) => {
              setRenaming(null);
              if (name) changeRoutine(r.id, { name }, 'rename', true);
            }}
          />
        ) : (
          <span className="cs-name">{r.name}</span>
        )}
        {r.cadence === 'day' && <Chain d={d} r={r} today={today} day={day} />}
      </>
    );
    const props = {
      className: `cs-card panel${green ? ' done' : ''}${drag?.id === r.id ? ' dragging' : ''}${drag?.at?.id === r.id ? (drag.at.after ? ' ins-after' : ' ins-before') : ''}`,
      'data-routine': r.id,
      style: { '--i': i } as CSSProperties,
    };
    // While its name is typed the card is no button: a space must not tick it.
    if (renaming === r.id)
      return (
        <div key={r.id} {...props}>
          {inside}
        </div>
      );
    return (
      <button
        key={r.id}
        {...props}
        role="checkbox"
        aria-checked={ticked}
        aria-label={`${r.name}${r.cadence === 'day' ? '' : `, ${frequency(r)}, done ${done}`}`}
        {...menu.bind}
        onContextMenu={(e) => {
          menuFor.current = r.id;
          menu.bind.onContextMenu(e);
        }}
        onPointerDown={(e) => {
          menuFor.current = r.id;
          menu.bind.onPointerDown(e);
          startDrag(e, r);
        }}
        onClick={() => {
          if (!justDragged.current) setMark(r.id, day, ticked ? null : 1);
        }}
      >
        {inside}
      </button>
    );
  };

  /** The card that starts a new routine of this kind: the last of its group. */
  const newCard = (cadence: Cadence) =>
    draft?.cadence === cadence ? (
      <div key="new" className="cs-card panel fresh">
        <Ring size={42} width={5} value={0} />
        <DraftField
          key={draft.n}
          placeholder="Name"
          label={NEW[cadence]}
          max={120}
          onAdd={(name, stay) => {
            addRoutine(name, cadence);
            if (stay) setDraft({ cadence, n: draft.n + 1 });
            return true;
          }}
          onClose={() => setDraft(null)}
        />
      </div>
    ) : (
      <button key="new" className="new-card cs-new" onClick={() => setDraft({ cadence, n: 0 })}>
        <Icon name="plus" size={16} />
        <span>{NEW[cadence]}</span>
      </button>
    );

  // (A day that is not today is named, so nothing is ticked on it by mistake.)
  const at = day ?? today;
  const heading: Record<Cadence, string> = {
    day: at === today ? 'Daily' : `Daily · ${DAY_SHORT[weekdayOf(at)]} ${fromIso(at).getDate()} ${monthName(at)}`,
    // (The week is in the title of the page.)
    week: 'Weekly',
    month: at.slice(0, 7) === today.slice(0, 7) ? 'Monthly' : `Monthly · ${monthName(at)}`,
  };
  const asked = menu.at ? d.routines.find((r) => r.id === menuFor.current && !r.until) : undefined;

  const choices = (r: Routine, day: string): (Choice | false)[] => {
    const marks = marksOf(d, r.id);
    const tickMark = <Icon name="check" size={14} />;
    const rests = marks.get(day) === 2;
    return [
      undoChoice(),
      'sep',
      r.cadence === 'day' && { icon: 'moon', label: day === today ? 'Rest day today' : 'Rest day', key: rests ? tickMark : undefined, onPick: () => setMark(r.id, day, rests ? null : 2) },
      r.cadence === 'day' && 'sep',
      { icon: 'pen', label: 'Rename', onPick: () => setRenaming(r.id) },
      // (One that was set to more times before the slider keeps them until it is moved.)
      r.cadence !== 'day' && { icon: 'repeat', label: 'Frequency', key: frequency(r), slide: { min: 1, max: Math.max(MOST_TIMES[r.cadence], r.times), value: r.times, onChange: (times) => changeRoutine(r.id, { times }, 'frequency') } },
      'sep',
      { icon: 'trash', label: 'Delete', danger: true, onPick: () => deleteRoutine(r.id) },
    ];
  };

  const dragged = drag && d.routines.find((r) => r.id === drag.id);
  /** The rolling means of the line as they stand (yesterday's), once a week or a month has gone by. */
  const means = (['week', 'month'] as const)
    .map((kind) => ({ kind, now: [...sum.means[kind]].reverse().find((v) => v !== null) ?? null }))
    .filter((m): m is { kind: 'week' | 'month'; now: number } => m.now !== null);

  return (
    <div ref={view} className={`listv${drag ? ' is-dragging' : ''}`}>
      <div className="cs">
        {sum.line.length > 0 && (
          <div className="cs-week">
            {sum.week.map(({ share, ok }, i) => {
              const it = addDays(start, i);
              const sel = it === day;
              return (
                <button key={i} className={`cs-day${sel ? ' sel' : ''}${it === today ? ' today' : ''}`} disabled={it > today} aria-pressed={sel} title={longDate(it)} aria-label={`${DAY_NAMES[i]}: ${share === null ? (it < today ? 'nothing to do' : 'nothing done yet') : `${Math.round(share * 100)} percent done`}`} onClick={() => setPicked(i)}>
                  <Ring size={sel ? 48 : 34} width={sel ? 5.5 : 4.5} value={share ?? 0}>
                    {ok && <Icon name="check" size={sel ? 20 : 14} />}
                  </Ring>
                  <span>{DAY_SHORT[i][0]}</span>
                </button>
              );
            })}
          </div>
        )}
        {day &&
          CADENCES.map((cadence) => (
            <section key={cadence} className="cs-group" data-cadence={cadence} aria-label={heading[cadence]}>
              <h3 className="month-h">{heading[cadence]}</h3>
              <div className={`cs-cards${drag?.at?.cadence === cadence && !drag.at.id ? ' land' : ''}`}>
                {listOf(d, cadence).map((r, i) => card(r, i, day))}
                {newCard(cadence)}
              </div>
            </section>
          ))}
        {sum.line.length > 0 && (
          <section className="cs-sum panel">
            <div className="cs-graph">
              <h3 className="month-h">Consistency</h3>
              {means.length > 0 && (
                <span className="cs-legend">
                  {means.map((m) => (
                    <span key={m.kind} className={m.kind}>
                      <i />
                      {m.kind === 'week' ? 'Week' : 'Month'} average <b>{Math.round(m.now * 100)}%</b>
                    </span>
                  ))}
                </span>
              )}
              <Line values={sum.line} start={sum.start} means={[{ kind: 'week', values: sum.means.week }, { kind: 'month', values: sum.means.month }]} />
            </div>
            {/* The streak of days, weeks and months, one row each with the dot of its colour (
                on a phone a row of three under the line). Weeks
                and months show also at 0; no "0 days": a streak that has not begun
                begins today. */}
            <div className="cs-streak">
              <h3 className="month-h">Streak</h3>
              <div className="cs-runs">
                {RUNS.map(({ kind, name, one, many }) => {
                  const n = kind === 'day' ? sum.streak : kind === 'week' ? sum.weeks : sum.months;
                  return (
                    <div key={kind} className={`cs-run ${kind}`}>
                      <span className="cs-run-h">
                        <i />
                        <span>{name}</span>
                      </span>
                      {kind === 'day' && n === 0 ? (
                        <b className="none">Starts today</b>
                      ) : (
                        <b className={n ? undefined : 'zero'}>
                          {n} <small>{n === 1 ? one : many}</small>
                        </b>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>
      {drag && dragged && (
        <div className="tag-ghost tagchip" style={{ left: inPage(drag.x) + 12, top: inPage(drag.y) + 10 }}>
          {dragged.name}
        </div>
      )}
      {menu.at && asked && day && <RowMenu at={menu.at} width={236} onClose={menu.close} choices={choices(asked, day)} />}
    </div>
  );
}
