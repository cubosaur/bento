import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, daysBetween, fromIso, mondayOf, monthName, weekdayOf } from '../../lib/dates';
import { Signal, useSignal } from '../../lib/signal';
import { Head } from './DayCards';
import { bounds, dayMonth, mean, MEASURES, points, shortDay, type Measure } from './measures';
import { Col, Dot, Line, path, Plot, r1, scale, ticks } from './Plot';
import { prefs } from './prefs';
import { changed, firstDay } from './store';

/* The trends: a chart for each measure over four weeks,
 * three months or a year, never two scales in one. Where the pointer stands in one of them, all
 * say that day. Over a long time each point is a week, and what adds up over a week (activity
 * time, intensity minutes, the training load, running) always is. */

/** The measure whose card or heading was clicked: the trends open at its chart. */
export const askedTrend = new Signal<string | null>(null);

interface Bucket {
  /** Its first day and the day after its last, counted from the first day that shows. */
  a: number;
  b: number;
  v: number;
  low?: number;
  text: string;
}

const LEFT = 34;
const FOOT = 18;

function buckets(m: Measure, from: string, to: string, byWeek: boolean): Bucket[] {
  if (!byWeek && !m.weekly) return points(m, from, to).map((p) => ({ a: daysBetween(from, p.day), b: daysBetween(from, p.day) + 1, v: p.v, low: m.low?.(p.day), text: shortDay(p.day) }));
  const out: Bucket[] = [];
  for (let start = mondayOf(from); start <= to; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const list = points(m, start, end);
    if (!list.length) continue;
    const v = list.map((p) => p.v);
    const sum = v.reduce((x, y) => x + y, 0);
    const low = m.low ? list.map((p) => m.low!(p.day)).filter((n) => n !== undefined) : [];
    out.push({
      a: Math.max(0, daysBetween(from, start)),
      b: Math.min(daysBetween(from, to), daysBetween(from, end)) + 1,
      v: m.weekly ? sum : sum / v.length,
      low: low.length ? mean(low) : undefined,
      text: `Week of ${dayMonth(start)}`,
    });
  }
  // (What adds up: a week cut by the start of the chart is no whole week.)
  return m.weekly && out.length > 1 && weekdayOf(from) !== 0 ? out.slice(1) : out;
}

function Chart({ m, list, from, days, at, move, h }: { m: Measure; list: Bucket[]; from: string; days: number; at: number | null; move: (day: number | null) => void; h: number }) {
  const on = at === null ? undefined : list.find((p) => at >= p.a && at < p.b);
  const highs = list.map((p) => p.v);
  const band = m.band?.(addDays(from, days - 1));
  let lo = 0;
  let hi = m.draw === 'range' ? 100 : Math.max(...highs);
  if (m.draw === 'line') {
    [lo, hi] = bounds(m, [...highs, ...(band ?? [])]);
    const room = (hi - lo) * 0.12;
    lo -= room;
    hi += room;
  }
  /** (A day or a week that still runs is no part of the average of what adds up.) */
  const whole = m.adds && list.length > 1 ? highs.slice(0, list[list.length - 1].b >= days ? -1 : undefined) : highs;
  const lowMean = m.low && list.some((p) => p.low !== undefined) ? mean(list.map((p) => p.low ?? p.v)) : undefined;
  return (
    <div className="ft-chart" data-measure={m.id}>
      <Head
        icon={m.icon}
        color={m.color}
        name={m.name}
        right={
          <>
            {on ? on.text : m.weekly ? 'average of a week' : 'average'} <b>{on ? m.say(on.v, on.low) : m.say(mean(whole), lowMean)}</b>
          </>
        }
      />
      <Plot
        h={h}
        label={`${m.name}: ${m.say(mean(whole), lowMean)} on average`}
        move={(f, w) => move(f === null ? null : Math.max(0, Math.min(days - 0.01, ((f * w - LEFT) / (w - LEFT)) * days)))}
        draw={(w) => {
          const base = h - FOOT;
          const x = scale(0, days, LEFT, w);
          const y = scale(lo, Math.max(hi, lo + 1e-6), base, 5);
          // The days under it: the Mondays of a few weeks, else the first of each month.
          const dates: { x: number; text: string }[] = [];
          for (let i = 0; i < days; i++) {
            const day = addDays(from, i);
            const px = x(i + (days <= 42 ? 0.5 : 0));
            if (!(days <= 42 ? weekdayOf(day) === 0 : fromIso(day).getDate() === 1)) continue;
            if (px > w - 16 || px - (dates[dates.length - 1]?.x ?? -99) < (days <= 42 ? 48 : 30)) continue;
            dates.push({ x: px, text: days <= 42 ? dayMonth(day) : monthName(day).slice(0, 3) });
          }
          const dots = list.map((p): [number, number] => [x((p.a + p.b) / 2), y(p.v)]);
          const end = on ? dots[list.indexOf(on)] : dots[dots.length - 1];
          return (
            <>
              {band && <rect className="band" x={LEFT} y={r1(y(band[1]))} width={w - LEFT} height={r1(y(band[0]) - y(band[1]))} />}
              {ticks(lo, hi, 3, m.step).map((v) => (
                <g key={v}>
                  <path className="gr" d={`M${LEFT} ${r1(y(v))}H${w}`} />
                  <text x={LEFT - 7} y={r1(y(v) + 4)} textAnchor="end">
                    {m.tick ? m.tick(v) : v}
                  </text>
                </g>
              ))}
              {on && <path className="cross" d={`M${r1(x((on.a + on.b) / 2))} 0V${base}`} />}
              {m.draw === 'line' ? (
                <>
                  <Line d={path(dots)} color={m.color} />
                  {end && <Dot x={end[0]} y={end[1]} color={m.color} />}
                </>
              ) : (
                list.map((p) => {
                  const step = x(p.b) - x(p.a);
                  const bw = Math.min(24, Math.max(1.5, step - (step > 5 ? 2 : 1)));
                  const px = (x(p.a) + x(p.b) - bw) / 2;
                  const dim = !!on && on !== p;
                  if (m.draw === 'range') return <rect key={p.a} x={r1(px)} y={r1(y(p.v))} width={r1(bw)} height={r1(Math.max(1, y(p.low ?? p.v) - y(p.v)))} rx={Math.min(4, bw / 2)} style={{ fill: m.color }} opacity={dim ? 0.55 : 1} />;
                  return p.v > 0 && <Col key={p.a} x={px} y={y(p.v)} w={bw} base={base} color={m.color} dim={dim} />;
                })
              )}
              {dates.map((d) => (
                <text key={d.text} x={r1(d.x)} y={h - 3} textAnchor="middle">
                  {d.text}
                </text>
              ))}
            </>
          );
        }}
      />
    </div>
  );
}

export function Trends({ today, mobile }: { today: string; mobile: boolean }) {
  const { range, hidden } = useSignal(prefs);
  const version = useSignal(changed);
  const asked = useSignal(askedTrend);
  const [at, setAt] = useState<number | null>(null);
  // No longer than there is data (a watch of two months has no year).
  const first = firstDay();
  const wanted = addDays(today, 1 - range);
  const from = first && first > wanted ? first : wanted;
  const days = daysBetween(from, today) + 1;
  const byWeek = days > 120;
  const shown = useMemo(
    () => MEASURES.filter((m) => !hidden.includes(m.group)).flatMap((m) => {
      const list = buckets(m, from, today, byWeek);
      // (One point is no trend, and what is never done is no chart.)
      return list.length > 1 && list.some((p) => p.v > 0) ? [{ m, list }] : [];
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [from, today, byWeek, hidden, version],
  );

  // Opened from a card: at its chart, which lights up for a moment.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!asked) return;
    const el = box.current?.querySelector<HTMLElement>(`[data-measure="${asked}"]`);
    el?.scrollIntoView({ block: 'center' });
    el?.classList.add('hot');
    const timer = window.setTimeout(() => {
      el?.classList.remove('hot');
      askedTrend.set(null);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [asked, shown.length]);

  if (!shown.length) return <p className="ft-none">Not enough days yet for a trend.</p>;
  return (
    <div className="ft-charts" ref={box}>
      {shown.map(({ m, list }) => (
        <Chart key={m.id} m={m} list={list} from={from} days={days} at={at} move={setAt} h={mobile ? 108 : 124} />
      ))}
    </div>
  );
}
