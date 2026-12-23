import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { addDays, DAY_NAMES, DAY_SHORT, fmtTime, fromIso, monthName } from '../../lib/dates';
import { useSignal } from '../../lib/signal';
import { hm, iconOf, isRun, km, many, mean, measure, points, usual } from './measures';
import { clamp, Plot, r1, scale } from './Plot';
import { prefs } from './prefs';
import { activitiesOf, dayOf, hasDay } from './store';

/* The week: a row for each day, the nights under each
 * other on the same hours, so a late one stands out, then the numbers and the activities. A click
 * on a day opens it, a click on a heading its trend. */

/** A bar for a night on the hours all nights of the week share. */
const Night = ({ from, to, lo, hi }: { from: number; to: number; lo: number; hi: number }) => (
  <Plot
    h={12}
    label={`From ${fmtTime(from)} to ${fmtTime(to)}`}
    draw={(w) => {
      const x = scale(lo, hi, 0, w);
      const marks: number[] = [];
      for (let m = Math.ceil(lo / 180) * 180; m <= hi; m += 180) marks.push(m);
      return (
        <>
          {marks.map((m) => (
            <path key={m} className="gr" d={`M${r1(x(m))} -4V16`} />
          ))}
          <rect x={r1(x(from))} y={0} width={r1(x(to) - x(from))} height={12} rx={5} style={{ fill: 'var(--fit-sleep)' }} />
        </>
      );
    }}
  />
);

/** A number as a dot on what is usual (the grey part). */
function Among({ v, range, color, lo, hi }: { v: number; range?: [number, number]; color: string; lo: number; hi: number }) {
  const at = (n: number) => clamp(((n - lo) / Math.max(1, hi - lo)) * 100, 5, 95);
  return (
    <div className="ft-track" style={{ '--c': color } as CSSProperties}>
      {range && <i className="u" style={{ left: `${at(range[0])}%`, right: `${100 - at(range[1])}%` }} />}
      <i className="p" style={{ left: `${at(v)}%` }} />
    </div>
  );
}

const Bar = ({ from = 0, to, color }: { from?: number; to: number; color: string }) => (
  <div className="ft-track" style={{ '--c': color } as CSSProperties}>
    <i style={{ left: `${clamp(from, 0, 100)}%`, right: `${100 - clamp(to, 0, 100)}%` }} />
  </div>
);

/** Under this width the columns have no room: the numbers of a day stand in one line then. */
const SLIM = 840;

export function WeekRows({ start, today, mobile, openDay, openTrend }: { start: string; today: string; mobile: boolean; openDay: (day: string) => void; openTrend: (id: string) => void }) {
  const { hidden } = useSignal(prefs);
  const box = useRef<HTMLDivElement>(null);
  const [slim, setSlim] = useState(mobile);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const look = () => setSlim(mobile || el.clientWidth < SLIM);
    look();
    const seen = new ResizeObserver(look);
    seen.observe(el);
    return () => seen.disconnect();
  }, [mobile]);
  const show = { sleep: !hidden.includes('sleep'), heart: !hidden.includes('heart'), energy: !hidden.includes('energy'), moves: !hidden.includes('moves') };
  const week = DAY_SHORT.map((_, i) => addDays(start, i));
  const here = week.filter(hasDay);
  const nights = here.flatMap((d) => dayOf(d).sleep ?? []);
  // From an hour before the earliest to an hour after the latest, at least 22:00 to 08:00.
  const lo = Math.floor(Math.min(-120, ...nights.map((n) => n.from)) / 60) * 60;
  const hi = Math.ceil(Math.max(480, ...nights.map((n) => n.to)) / 60) * 60;
  /** The scale of a dot: what the last three months had. */
  const spread = (id: string): [number, number] => {
    const v = points(measure(id), addDays(start, -84), addDays(start, 6)).map((p) => p.v);
    return v.length ? [Math.min(...v) - 2, Math.max(...v) + 2] : [0, 1];
  };
  const hrv = spread('hrv');
  const rhr = spread('rhr');
  const avg = (id: string) => {
    const v = here.map((d) => measure(id).of(d)).filter((n) => n !== undefined);
    return v.length ? mean(v) : null;
  };
  const acts = here.flatMap(activitiesOf);
  const runs = acts.filter(isRun).reduce((s, a) => s + (a.far ?? 0), 0);
  const num = (id: string, write: (n: number) => ReactNode = Math.round) => {
    const v = avg(id);
    return v === null ? '–' : write(v);
  };

  const name = (d: string, i: number) => (
    <span className="ft-dn">
      <small>{DAY_SHORT[i]}</small>
      <b>{fromIso(d).getDate()}</b>
    </span>
  );
  const chips = (d: string) =>
    show.moves && (
      <div className="ft-chips">
        {activitiesOf(d).map((a) => (
          <span className="ft-act" key={a.id} title={`${a.name}, ${fmtTime(a.at)}, ${hm(a.len)}`}>
            <Icon name={iconOf(a)} size={14} />
            <span>{a.far ? `${km(a.far)} km` : a.name}</span>
            <small>{hm(a.len)}</small>
          </span>
        ))}
      </div>
    );
  const row = (d: string, i: number, inside: ReactNode) => {
    const none = !hasDay(d);
    return (
      <button
        key={d}
        className={`ft-row${d === today ? ' today' : ''}${none ? ' none' : ''}`}
        disabled={d > today}
        aria-label={`${DAY_NAMES[i]} ${fromIso(d).getDate()} ${monthName(d)}${none ? '' : ': open the day'}`}
        onClick={() => openDay(d)}
      >
        {name(d, i)}
        {!none && inside}
      </button>
    );
  };

  if (slim) {
    return (
      <div className="ft-week slim" ref={box}>
        {week.map((d, i) => {
          const p = dayOf(d);
          // (One that is missing keeps its place, so the numbers stand under each other.)
          const nums: [string, string, ReactNode][] = [];
          if (show.sleep) nums.push(['moon', 'var(--fit-sleep)', p.sleep ? hm(p.sleep.total) : '–']);
          if (show.heart) nums.push(['pulse', 'var(--fit-hrv)', p.hrv?.avg ?? '–'], ['heart', 'var(--fit-heart)', p.sum?.rhr ?? '–']);
          if (show.energy) nums.push(['battery', 'var(--fit-energy)', p.sum?.bbHigh ?? '–']);
          if (show.moves) nums.push(['stairs', 'var(--fit-move)', p.sum?.steps !== undefined ? many(p.sum.steps) : '–']);
          return row(
            d,
            i,
            <span className="ft-cell">
              <span className="ft-nums">
                {nums.map(([icon, color, v]) => (
                  <span key={icon} style={{ '--c': color } as CSSProperties}>
                    <Icon name={icon} size={13} />
                    {v}
                  </span>
                ))}
              </span>
              {show.sleep && p.sleep && <Night from={p.sleep.from} to={p.sleep.to} lo={lo} hi={hi} />}
              {activitiesOf(d).length > 0 && chips(d)}
            </span>,
          );
        })}
      </div>
    );
  }

  const heads: (readonly [string, string, string, string] | false)[] = [
    show.sleep && ['sleep', 'moon', 'var(--fit-sleep)', 'Sleep'],
    show.heart && ['hrv', 'pulse', 'var(--fit-hrv)', 'HRV'],
    show.heart && ['rhr', 'heart', 'var(--fit-heart)', 'Resting'],
    show.energy && ['battery', 'battery', 'var(--fit-energy)', 'Battery'],
    show.energy && ['stress', 'wave', 'var(--fit-stress)', 'Stress'],
    show.moves && ['steps', 'stairs', 'var(--fit-move)', 'Steps'],
    show.moves && ['time', 'shoe', 'var(--fit-move)', 'Activities'],
  ];
  const cols = ['44px', show.sleep && 'minmax(170px, 1.5fr)', show.heart && '78px 78px', show.energy && '78px 78px', show.moves && '84px minmax(130px, 1.1fr)'].filter(Boolean).join(' ');
  return (
    <div className="ft-week" ref={box} style={{ '--cols': cols } as CSSProperties}>
      <div className="ft-row head">
        <span />
        {heads.map(
          (h) =>
            h && (
              <button key={h[0]} className="ft-h" style={{ '--c': h[2] } as CSSProperties} title="Open its trend" onClick={() => openTrend(h[0])}>
                <Icon name={h[1]} size={14} />
                <span className="ft-cap">{h[3]}</span>
              </button>
            ),
        )}
      </div>
      {week.map((d, i) => {
        const { sum: s, sleep, hrv: h } = dayOf(d);
        return row(
          d,
          i,
          <>
            {show.sleep && (
              <span className="ft-cell">
                {sleep && (
                  <>
                    <span className="ft-ln">
                      <b>{hm(sleep.total)}</b>
                      <small>
                        {fmtTime(sleep.from)} – {fmtTime(sleep.to)}
                        {sleep.score && ` · ${sleep.score}`}
                      </small>
                    </span>
                    <Night from={sleep.from} to={sleep.to} lo={lo} hi={hi} />
                  </>
                )}
              </span>
            )}
            {show.heart && (
              <span className="ft-cell">
                {h?.avg && (
                  <>
                    <span className="ft-ln">
                      <b>{h.avg}</b>
                      <small>ms</small>
                    </span>
                    <Among v={h.avg} range={usual(measure('hrv'), d)} color="var(--fit-hrv)" lo={hrv[0]} hi={hrv[1]} />
                  </>
                )}
              </span>
            )}
            {show.heart && (
              <span className="ft-cell">
                {s?.rhr && (
                  <>
                    <span className="ft-ln">
                      <b>{s.rhr}</b>
                      <small>bpm</small>
                    </span>
                    <Among v={s.rhr} range={usual(measure('rhr'), d)} color="var(--fit-heart)" lo={rhr[0]} hi={rhr[1]} />
                  </>
                )}
              </span>
            )}
            {show.energy && (
              <span className="ft-cell">
                {s?.bbHigh !== undefined && (
                  <>
                    <span className="ft-ln">
                      <b>{s.bbHigh}</b>
                      <small>{s.bbLow}</small>
                    </span>
                    <Bar from={s.bbLow} to={s.bbHigh} color="var(--fit-energy)" />
                  </>
                )}
              </span>
            )}
            {show.energy && (
              <span className="ft-cell">
                {s?.stress !== undefined && (
                  <>
                    <span className="ft-ln">
                      <b>{s.stress}</b>
                    </span>
                    <Bar to={s.stress} color="var(--fit-stress)" />
                  </>
                )}
              </span>
            )}
            {show.moves && (
              <span className="ft-cell">
                {s?.steps !== undefined && (
                  <>
                    <span className="ft-ln">
                      <b>{many(s.steps)}</b>
                    </span>
                    <Bar to={(s.steps / (s.goal ?? 10_000)) * 100} color="var(--fit-move)" />
                  </>
                )}
              </span>
            )}
            {chips(d)}
          </>,
        );
      })}
      {here.length > 0 && (
        <div className="ft-row foot">
          <small>Average</small>
          {show.sleep && <b>{num('sleep', hm)}</b>}
          {show.heart && <b>{num('hrv')}</b>}
          {show.heart && <b>{num('rhr')}</b>}
          {show.energy && <b>{num('battery')}</b>}
          {show.energy && <b>{num('stress')}</b>}
          {show.moves && <b>{num('steps', many)}</b>}
          {show.moves && <b>{[acts.length > 0 && `${hm(acts.reduce((t, a) => t + a.len, 0))} in all`, runs && `${km(runs)} km run`].filter(Boolean).join(' · ')}</b>}
        </div>
      )}
    </div>
  );
}
