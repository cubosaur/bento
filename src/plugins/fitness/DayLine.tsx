import { useEffect, useState, type ReactNode } from 'react';
import { addDays, fmtTime } from '../../lib/dates';
import { useService } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import { Head, Small } from './DayCards';
import { hm, many } from './measures';
import { Dot, Line, path, Plot, r1, scale, thin } from './Plot';
import { prefs } from './prefs';
import { activitiesOf, curvesOf, dayOf, hasDay } from './store';

/* The day as one line of time: the night, the heart rate,
 * HRV, Body Battery and blood oxygen under each other on the same hours, with the activities as
 * columns through all of them and the meetings of the calendar at the bottom (the offer
 * `calendar.events`; without the Calendar plugin that line is not there). Where the pointer
 * stands, all of them say that minute. Garmin gives no stress over the day, only its sum: that
 * is on the cards. */

const DAY = 1440;

interface Lane {
  id: string;
  icon: string;
  color: string;
  name: string;
  h: number;
  /** The number of the day, and the one at a minute. */
  rest: ReactNode;
  unit?: string;
  at: (m: number) => ReactNode;
  draw: (w: number, x: (m: number) => number, h: number) => ReactNode;
}

const near = (list: [number, number][], m: number, within: number): number | null => {
  if (!list.length) return null;
  const p = list.reduce((a, b) => (Math.abs(b[0] - m) < Math.abs(a[0] - m) ? b : a));
  return Math.abs(p[0] - m) <= within ? p[1] : null;
};

/** The line, broken where nothing was measured for a while. */
function Curve({ list, w, x, y, color, gap }: { list: [number, number][]; w: number; x: (m: number) => number; y: (v: number) => number; color: string; gap: number }) {
  const parts: [number, number][][] = [];
  let last = -Infinity;
  for (const p of thin(list, w)) {
    if (p[0] - last > gap) parts.push([]);
    parts[parts.length - 1].push([x(p[0]), y(p[1])]);
    last = p[0];
  }
  return <Line d={parts.map(path).join('')} color={color} />;
}

export function DayLine({ day, today, mobile, openTrend }: { day: string; today: string; mobile: boolean; openTrend: (id: string) => void }) {
  const { hidden } = useSignal(prefs);
  const calendar = useService('calendar.events');
  const [, again] = useState(0);
  useEffect(() => {
    if (!calendar) return;
    void calendar.fresh(day).catch(() => undefined);
    return calendar.watch(() => again((n) => n + 1));
  }, [calendar, day]);
  const [minute, setMinute] = useState<number | null>(null);
  if (!hasDay(day)) return <p className="ft-none">Nothing from your watch on this day.</p>;

  const s = dayOf(day).sum;
  const c = curvesOf(day) ?? {};
  const show = (g: 'sleep' | 'heart' | 'energy' | 'moves') => !hidden.includes(g);
  /** The night that ended on this day, and the one that began on it. */
  const tonight = dayOf(addDays(day, 1)).sleep;
  const nights = [dayOf(day).sleep, tonight && { ...tonight, from: tonight.from + DAY, to: tonight.to + DAY }].filter((n) => !!n && n.from < DAY && n.to > 0) as { from: number; to: number; total: number }[];
  const acts = show('moves') ? activitiesOf(day) : [];
  const meetings = (calendar?.on(day) ?? []).filter((e) => e.start !== null);
  const heart = c.heart ?? [];
  // (A night begins before the day: what was before midnight is on the day before.)
  const hrv = (c.hrv ?? []).filter(([m]) => m >= 0 && m <= DAY);
  const batt = c.batt ?? [];
  const oxygen = c.oxygen ?? [];
  const top = Math.max(120, Math.ceil((s?.hrHigh ?? 0) / 20) * 20);
  const now = new Date();
  const nowAt = day === today ? now.getHours() * 60 + now.getMinutes() : null;

  const curve = (list: [number, number][], lo: number, hi: number, color: string, gap: number, fill = false) => (w: number, x: (m: number) => number, h: number) => {
    const y = scale(lo, hi, h - 3, 4);
    const pts = thin(list, w).map(([m, v]): [number, number] => [x(m), y(v)]);
    const end = pts[pts.length - 1];
    return (
      <>
        {fill && end && <path d={`${path(pts)}L${r1(end[0])} ${h - 1}L${r1(pts[0][0])} ${h - 1}z`} style={{ fill: color }} opacity={0.14} />}
        <Curve list={list} w={w} x={x} y={y} color={color} gap={gap} />
        {end && day === today && <Dot x={end[0]} y={end[1]} color={color} />}
      </>
    );
  };

  const lanes: (Lane | false)[] = [
    show('sleep') &&
      nights.length > 0 && {
        id: 'sleep',
        icon: 'moon',
        color: 'var(--fit-sleep)',
        name: 'Sleep',
        h: 30,
        rest: dayOf(day).sleep ? hm(dayOf(day).sleep!.total) : '–',
        at: (m) => (nights.some((n) => m >= n.from && m < n.to) ? 'Asleep' : 'Awake'),
        draw: (_w, x, h) =>
          nights.map((n) => {
            const a = x(Math.max(0, n.from));
            return <rect key={n.from} x={r1(a)} y={h / 2 - 8} width={r1(x(Math.min(DAY, n.to)) - a)} height={16} rx={5} style={{ fill: 'var(--fit-sleep)' }} />;
          }),
      },
    show('heart') &&
      heart.length > 0 && {
        id: 'heart',
        icon: 'heart',
        color: 'var(--fit-heart)',
        name: 'Heart rate',
        h: mobile ? 66 : 92,
        rest: s?.rhr ?? '–',
        unit: 'bpm',
        at: (m) => near(heart, m, 8) ?? '–',
        draw: (w, x, h) => (
          <>
            {s?.rhr && <path className="goal" d={`M0 ${r1(scale(40, top, h - 3, 4)(s.rhr))}H${w}`} />}
            {curve(heart, 40, top, 'var(--fit-heart)', 20)(w, x, h)}
          </>
        ),
      },
    show('heart') &&
      hrv.length > 0 && {
        id: 'hrv',
        icon: 'pulse',
        color: 'var(--fit-hrv)',
        name: 'HRV',
        h: 46,
        rest: dayOf(day).hrv?.avg ?? '–',
        unit: 'ms',
        at: (m) => near(hrv, m, 8) ?? '–',
        draw: (w, x, h) => {
          const v = hrv.map((p) => p[1]);
          return curve(hrv, Math.min(...v) - 2, Math.max(...v), 'var(--fit-hrv)', 20)(w, x, h);
        },
      },
    show('energy') &&
      batt.length > 0 && {
        id: 'batt',
        icon: 'battery',
        color: 'var(--fit-energy)',
        name: 'Body Battery',
        h: mobile ? 52 : 70,
        rest: day === today ? (s?.bbNow ?? '–') : (s?.bbHigh ?? '–'),
        at: (m) => near(batt, m, 40) ?? '–',
        draw: curve(batt, 0, 100, 'var(--fit-energy)', 90, true),
      },
    show('energy') &&
      oxygen.length > 0 && {
        id: 'oxygen',
        icon: 'water',
        color: 'var(--fit-energy)',
        name: 'Blood oxygen',
        h: 40,
        rest: s?.oxygen ?? '–',
        unit: '%',
        at: (m) => near(oxygen, m, 40) ?? '–',
        draw: curve(oxygen, 85, 100, 'var(--fit-energy)', 90),
      },
  ];
  const list = lanes.filter((l) => l !== false);
  if (!list.length) return <p className="ft-none">No curves for this day yet.</p>;
  const move = (f: number | null) => setMinute(f === null ? null : Math.round(f * DAY));
  const act = minute !== null && acts.find((a) => minute >= a.at && minute < a.at + Math.max(a.len, 10));
  const meeting = minute !== null && meetings.find((e) => minute >= e.start! && minute < (e.end ?? e.start! + 30));

  /** What goes through every lane: the hours, the activities, the time now, the pointer. */
  const through = (w: number, h: number) => {
    const x = scale(0, DAY, 0, w);
    return (
      <>
        {acts.map((a) => (
          <rect key={a.id} x={r1(x(a.at))} y={-8} width={r1(Math.max(3, x(a.at + a.len) - x(a.at)))} height={h + 16} style={{ fill: 'var(--fit-move)' }} opacity={0.22} />
        ))}
        {[0, 360, 720, 1080].map((m) => (
          <path key={m} className="gr" d={`M${r1(x(m)) + 0.5} -8V${h + 8}`} />
        ))}
      </>
    );
  };
  const over = (w: number, h: number) => {
    const x = scale(0, DAY, 0, w);
    return (
      <>
        {nowAt !== null && <path className="now" d={`M${r1(x(nowAt))} -8V${h + 8}`} />}
        {minute !== null && <path className="cross" d={`M${r1(x(minute))} -8V${h + 8}`} />}
      </>
    );
  };
  const hours = 22;
  return (
    <>
    <div className="ft-lanes">
      {list.map((l) => (
        <div className="ft-lane" key={l.id}>
          <div className="ft-lane-h">
            <Head icon={l.icon} color={l.color} name={l.name} />
            <span className="ft-v">
              <b>{minute === null ? l.rest : l.at(minute)}</b>
              {l.unit && <small>{l.unit}</small>}
            </span>
          </div>
          <Plot
            h={l.h}
            label={`${l.name} over the day`}
            move={move}
            draw={(w) => (
              <>
                {through(w, l.h)}
                {l.draw(w, scale(0, DAY, 0, w), l.h)}
                {over(w, l.h)}
              </>
            )}
          />
        </div>
      ))}
      <div className="ft-lane">
        <div className="ft-lane-h">
          <Head icon={meetings.length ? 'calendar' : 'clock'} color="var(--gbd)" name={meetings.length ? 'Meetings' : 'Time'} />
          <span className="ft-v">
            <b className="ft-what">{minute === null ? meetings.length || '' : fmtTime(minute)}</b>
            {minute !== null && (act || meeting) && <small>{act ? act.name : meeting ? meeting.title : ''}</small>}
          </span>
        </div>
        <Plot
          h={(meetings.length ? 26 : 2) + hours}
          label="The hours of the day and its meetings"
          move={move}
          draw={(w) => {
            const x = scale(0, DAY, 0, w);
            const bars = meetings.length ? 26 : 2;
            return (
              <>
                {through(w, bars - 6)}
                {meetings.map((e) => {
                  const a = x(e.start!);
                  const bw = Math.max(5, x(e.end ?? e.start! + 30) - a - 2);
                  // (The title only where it fits: the pointer says the others.)
                  const room = Math.floor((bw - 16) / 6);
                  return (
                    <g key={e.id + e.start}>
                      <rect x={r1(a + 1)} y={1} width={r1(bw)} height={20} rx={Math.min(6, bw / 2)} style={{ fill: 'var(--accent-bg)' }} />
                      {bw > 10 && <rect x={r1(a + 5)} y={5} width={3} height={12} rx={1.5} style={{ fill: 'var(--accent)' }} />}
                      {room > 3 && (
                        <text x={r1(a + 12)} y={15} className="in">
                          {e.title.length > room ? `${e.title.slice(0, room - 1)}…` : e.title}
                        </text>
                      )}
                    </g>
                  );
                })}
                {over(w, bars - 6)}
                {Array.from({ length: mobile ? 5 : 9 }, (_, i) => (i * DAY) / (mobile ? 4 : 8)).map((m) => (
                  <text key={m} x={r1(x(m))} y={bars + hours - 5} textAnchor={m === 0 ? 'start' : m === DAY ? 'end' : 'middle'}>
                    {m === DAY ? '24:00' : fmtTime(m)}
                  </text>
                ))}
              </>
            );
          }}
        />
      </div>
    </div>
    {/* What has no curve: as the small cards of the other look. */}
    <div className="ft-tiles">
      {show('energy') && s?.stress !== undefined && <Small id="stress" day={day} unit="average" rest={s.stressMax !== undefined && `highest ${s.stressMax}`} open={openTrend} />}
      {show('moves') && s?.steps !== undefined && <Small id="steps" day={day} goal={s.goal} rest={s.goal && `of ${many(s.goal)}`} open={openTrend} />}
      {show('heart') && s?.rhr && <Small id="rhr" name="Resting heart" day={day} unit="bpm" open={openTrend} />}
      {show('sleep') && dayOf(day).sleep?.score && <Small id="score" day={day} open={openTrend} />}
    </div>
    </>
  );
}
