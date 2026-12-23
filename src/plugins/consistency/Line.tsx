import { useEffect, useRef, useState } from 'react';
import { addDays, fromIso, mondayOf, monthName } from '../../lib/dates';

/* The line of Consistency: how much of each day was done, up to a year, as one soft curve.
 * A point is a day; on a line too long for that, the mean of some days next to each
 * other. The curve never goes over or under its points, so the line has no peak that was not there.
 * Today is not over: the way to it is dashed, and it has no point before something was ticked.
 * Under it, thinner, the rolling means of the last week and month (orange and blue), once a whole
 * week or month has gone by: they end yesterday. */

const HEIGHT = 132;
const TOP = 10;
const BOTTOM = 22;
const LEFT = 38;
const RIGHT = 8;
/** The most points of the curve and the least room between two of them (with more the line is
 *  jagged), and the fewest days the width stands for (a new line starts at the left and has room
 *  to grow). */
const POINTS = 40;
const APART = 10;
const LEAST_DAYS = 28;
const MOST_DAYS = 365;

type Point = [x: number, y: number];
const at = (p: Point) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

/** A curve through the points without overshoot (monotone cubic, Fritsch and Carlson): its part
 *  from each point to the next. */
function curve(p: Point[]): string[] {
  if (p.length < 2) return [];
  const n = p.length;
  const dx = p.slice(1).map((q, i) => q[0] - p[i][0]);
  const slope = p.slice(1).map((q, i) => (q[1] - p[i][1]) / dx[i]);
  const m = p.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const a = slope[i - 1];
    const b = slope[i];
    if (a * b <= 0) return 0;
    const w1 = 2 * dx[i] + dx[i - 1];
    const w2 = dx[i] + 2 * dx[i - 1];
    return (w1 + w2) / (w1 / a + w2 / b);
  });
  return dx.map((w, i) => {
    const t = w / 3;
    return `C${(p[i][0] + t).toFixed(1)} ${(p[i][1] + m[i] * t).toFixed(1)} ${(p[i + 1][0] - t).toFixed(1)} ${(p[i + 1][1] - m[i + 1] * t).toFixed(1)} ${at(p[i + 1])}`;
  });
}

/** The dates under the line: the months, or on a short line the Mondays. */
function labels(start: string, days: number, room: number): { at: number; text: string }[] {
  const out: { at: number; text: string }[] = [];
  if (days > 70) {
    for (let i = 0; i < days; i++) {
      const day = addDays(start, i);
      if (day.endsWith('-01')) out.push({ at: i, text: monthName(day).slice(0, 3) });
    }
  } else {
    const monday = mondayOf(start);
    for (let i = monday === start ? 0 : 7 - Math.round((fromIso(start).getTime() - fromIso(monday).getTime()) / 86400000); i < days; i += 7) {
      const day = addDays(start, i);
      out.push({ at: i, text: `${fromIso(day).getDate()} ${monthName(day).slice(0, 3)}` });
    }
  }
  const every = Math.max(1, Math.ceil((out.length * 46) / Math.max(1, room)));
  return out.filter((_, i) => i % every === 0);
}

/** A rolling mean drawn under the line: its kind (the class that gives its colour) and its days. */
export interface Mean {
  kind: 'week' | 'month';
  values: (number | null)[];
}

export function Line({ values, start, means = [] }: { values: (number | null)[]; start: string; means?: Mean[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const cut = Math.max(0, values.length - MOST_DAYS);
  const shown = values.slice(cut);
  const first = addDays(start, cut);
  const days = Math.max(LEAST_DAYS, shown.length);
  const room = width - LEFT - RIGHT;
  const x = (i: number) => LEFT + (i / (days - 1)) * room;
  const y = (v: number) => TOP + (1 - v) * (HEIGHT - TOP - BOTTOM);

  const last = shown.length - 1;
  const step = Math.max(Math.ceil(days / POINTS), Math.ceil(((days - 1) * APART) / Math.max(1, room)));
  /** The points of the days before today, from yesterday back. (A day with nothing to do has no point.) */
  const before = (series: (number | null)[]): Point[] => {
    const out: Point[] = [];
    for (let end = last; end > 0; end -= step) {
      const from = Math.max(0, end - step);
      const part = series.slice(from, end).filter((v) => v !== null);
      // (Not a few days left over at the start: two points close to each other make a bend.)
      if (part.length && (end - from > step / 2 || !out.length)) out.unshift([x((from + end - 1) / 2), y(part.reduce((a, b) => a + b, 0) / part.length)]);
    }
    return out;
  };
  const points = before(shown);
  // The means end yesterday (today is not over), and only once a week or a month has gone by.
  const lines = means
    .map((m) => ({ kind: m.kind, points: before(m.values.slice(cut)), now: [...m.values].reverse().find((v) => v !== null) ?? null }))
    .filter((m) => m.points.length > 0);
  const now = shown[last];
  const done = points.length;
  if (now !== null && now !== undefined) points.push([x(last), y(now)]);
  const parts = curve(points);
  const line = parts.slice(0, Math.max(0, done - 1)).join('');
  const open = points.length > done ? (parts[done - 1] ?? '') : '';
  const end = points[points.length - 1];

  return (
    <div className="cs-line" ref={box}>
      {room > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={[now === null || now === undefined ? 'Consistency' : `Consistency, today ${Math.round(now * 100)} percent`, ...lines.map((m) => `${m.kind} average ${Math.round((m.now ?? 0) * 100)} percent`)].join(', ')}>
          {[0, 0.5, 1].map((v) => (
            <g key={v}>
              <path className="cs-rule" d={`M${LEFT} ${y(v)}H${width - RIGHT}`} />
              <text x={0} y={y(v) + 3.5}>
                {v * 100}%
              </text>
            </g>
          ))}
          {labels(first, days, room).map((l) => (
            <text key={l.at} x={Math.min(x(l.at), width - 36)} y={HEIGHT - 5}>
              {l.text}
            </text>
          ))}
          {line && <path className="cs-area" d={`M${at(points[0])}${line}L${points[done - 1][0].toFixed(1)} ${y(0)}L${points[0][0].toFixed(1)} ${y(0)}Z`} />}
          {/* (The month first: the week, which moves more, over it.) */}
          {[...lines].reverse().map((m) => {
            const tip = m.points[m.points.length - 1];
            return (
              <g key={m.kind} className={m.kind}>
                {m.points.length > 1 && <path className="cs-avg" d={`M${at(m.points[0])}${curve(m.points).join('')}`} />}
                <circle className="cs-avg-end" cx={tip[0]} cy={tip[1]} r={2.5} />
              </g>
            );
          })}
          {line && <path className="cs-curve" d={`M${at(points[0])}${line}`} />}
          {open && <path className="cs-curve open" d={`M${at(points[done - 1])}${open}`} />}
          {end && <circle className="cs-now" cx={end[0]} cy={end[1]} r={4} />}
        </svg>
      )}
    </div>
  );
}
