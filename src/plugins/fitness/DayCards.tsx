import { useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { addDays, DAY_SHORT, daysBetween, fmtTime, mondayOf } from '../../lib/dates';
import { useSignal } from '../../lib/signal';
import { bounds, hm, iconOf, intensity, isRun, km, latest, many, mean, measure, one, points, shortDay, usual, words, type Measure, type Point } from './measures';
import { Col, Dot, Line, path, Plot, r1, scale, thin } from './Plot';
import { prefs } from './prefs';
import { activitiesOf, curvesOf, dayOf, hasDay, state, type Activity } from './store';

/* The day as cards: a card for each measure, with the
 * number of the day, what is usual for the person (the grey band) and the last weeks. A click on
 * a card opens its trend; a click on an activity shows all that Garmin has of it. A card without
 * data is not there (the watch does not measure it, or nothing is logged in Garmin). */

/** The heading of a card: its icon in its colour, its name. */
export function Head({ icon, color, name, right }: { icon: string; color: string; name: string; right?: ReactNode }) {
  return (
    <div className="ft-h" style={{ '--c': color } as CSSProperties}>
      <Icon name={icon} size={16} />
      <span className="ft-cap">{name}</span>
      {right && <span className="ft-r">{right}</span>}
    </div>
  );
}

/** A card; with `open` it is a button. */
function Tile({ wide, open, label, expanded, children }: { wide?: boolean; open?: () => void; label: string; expanded?: boolean; children: ReactNode }) {
  return (
    <div
      className={`ft-tile${wide ? ' wide' : ''}${open ? ' can' : ''}`}
      role={open ? 'button' : 'group'}
      tabIndex={open ? 0 : undefined}
      aria-label={label}
      aria-expanded={expanded}
      onClick={open}
      onKeyDown={
        open &&
        ((e) => {
          if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          open();
        })
      }
    >
      {children}
    </div>
  );
}

const Big = ({ v, unit }: { v: ReactNode; unit?: string }) => (
  <span className="ft-v">
    <b>{v}</b>
    {unit && <small>{unit}</small>}
  </span>
);

type Fact = [string, ReactNode] | false | undefined | null | 0 | '';
/** A few numbers in a line, each with its word. */
function Facts({ list }: { list: Fact[] }) {
  return (
    <div className="ft-facts">
      {list.map(
        (f) =>
          f && (
            <span key={f[0]}>
              <b>{f[1]}</b> {f[0]}
            </span>
          ),
      )}
    </div>
  );
}

/** Parts of a whole: one bar, and a key with the length of each. */
function Shares({ parts, above = 0 }: { parts: { name: string; color: string; v: number; tip?: string }[]; above?: number }) {
  const list = parts.filter((p) => p.v > above);
  if (!list.length) return null;
  return (
    <>
      <div className="ft-stages" aria-hidden="true">
        {list.map((p) => (
          <i key={p.name} style={{ flex: p.v, background: p.color }} title={`${p.name}: ${hm(p.v)}`} />
        ))}
      </div>
      <div className="ft-key">
        {list.map((p) => (
          <span key={p.name} style={{ '--c': p.color } as CSSProperties} title={p.tip}>
            <i />
            {p.name} <em>{hm(p.v)}</em>
          </span>
        ))}
      </div>
    </>
  );
}
/** A colour, weaker or stronger: the parts of one thing that has an order. */
const shade = (color: string, percent: number): string => `color-mix(in srgb, ${color} ${percent}%, var(--panel))`;

const SPARK = 28;

/** Four weeks of one number: the usual as a band, the line (or columns), the day as a dot. While
 *  the pointer is over it, the line under the number says the day it stands on. */
function Trend({ m, day, rest, goal }: { m: Measure; day: string; rest: ReactNode; goal?: number }) {
  const [at, setAt] = useState<Point | null>(null);
  const h = 40;
  const from = addDays(day, 1 - SPARK);
  const list = points(m, from, day);
  const index = (d: string) => daysBetween(from, d);
  const band = m.draw === 'line' ? usual(m, day) : undefined;
  const all = list.map((p) => p.v).concat(band ?? [], goal ?? []);
  const [lo, hi] = m.draw === 'line' && all.length ? bounds(m, all) : [0, Math.max(...all, 1)];
  return (
    <>
      <span className="ft-s">{at ? `${shortDay(at.day)} · ${m.say(at.v)}` : rest}</span>
      <div className="ft-c">
        <Plot
          h={h}
          label={`${m.name}, four weeks`}
          move={(f) => {
            if (f === null || !list.length) return setAt(null);
            const i = f * (SPARK - 1);
            setAt(list.reduce((a, b) => (Math.abs(index(b.day) - i) < Math.abs(index(a.day) - i) ? b : a)));
          }}
          draw={(w) => {
            if (m.draw === 'col') {
              const y = scale(0, hi, h - 1, 3);
              const step = w / SPARK;
              const bw = Math.max(2, Math.min(24, step - 2));
              return (
                <>
                  <path className="gr" d={`M0 ${h - 0.5}H${w}`} />
                  {goal !== undefined && <path className="goal" d={`M0 ${r1(y(goal))}H${w}`} />}
                  {list.map((p) => p.v > 0 && <Col key={p.day} x={step * index(p.day) + (step - bw) / 2} y={y(p.v)} w={bw} base={h - 1} color={m.color} dim={p.day !== (at?.day ?? day)} />)}
                </>
              );
            }
            const x = scale(0, SPARK - 1, 3, w - 6);
            const y = scale(lo, hi, h - 5, 5);
            const end = at ?? list[list.length - 1];
            return (
              <>
                {band && <rect className="band" x="0" y={r1(y(band[1]))} width={w} height={r1(y(band[0]) - y(band[1]))} rx="4" />}
                <Line d={path(list.map((p) => [x(index(p.day)), y(p.v)]))} color={m.color} />
                {end && <Dot x={x(index(end.day))} y={y(end.v)} color={m.color} />}
              </>
            );
          }}
        />
      </div>
    </>
  );
}

/** A measure as a small card: the number of the day and its four weeks. */
export function Small({ id, name, day, unit, rest, goal, open }: { id: string; name?: string; day: string; unit?: string; rest?: ReactNode; goal?: number; open: (id: string) => void }) {
  const m = measure(id);
  const v = m.of(day);
  const write = (n: number) => (n >= 1000 ? many(n) : one(n));
  const week = points(m, addDays(day, -6), day).map((p) => p.v);
  return (
    <Tile label={`${m.name}: ${v === undefined ? 'nothing' : m.say(v)}. Open its trend`} open={() => open(id)}>
      <Head icon={m.icon} color={m.color} name={name ?? m.name} />
      <Big v={v === undefined ? '–' : write(v)} unit={v === undefined ? undefined : unit} />
      <Trend m={m} day={day} goal={goal} rest={rest || (week.length ? `7 days: ${write(m.tick === one ? mean(week) : Math.round(mean(week)))}` : '')} />
    </Tile>
  );
}

/** A measure that is not there every day (a weight, VO2 max, the fitness age): the last one, and
 *  how it went in half a year. */
function Rare({ id, day, unit, rest, open }: { id: string; day: string; unit?: string; rest?: (at: string) => string; open: (id: string) => void }) {
  const m = measure(id);
  const [at, setAt] = useState<Point | null>(null);
  const last = latest(m, day);
  if (!last) return null;
  const list = points(m, addDays(day, -180), day);
  const first = list[0]?.day ?? day;
  const i = (d: string) => daysBetween(first, d);
  const v = list.map((p) => p.v);
  return (
    <Tile label={`${m.name}: ${m.say(last.v)}. Open its trend`} open={() => open(id)}>
      <Head icon={m.icon} color={m.color} name={m.name} />
      <Big v={one(last.v)} unit={unit} />
      <span className="ft-s">{at ? `${shortDay(at.day)} · ${m.say(at.v)}` : rest?.(last.day) || (last.day === day ? '' : shortDay(last.day))}</span>
      <div className="ft-c">
        {list.length > 1 && (
          <Plot
            h={40}
            label={`${m.name}, the last months`}
            move={(f) => {
              if (f === null) return setAt(null);
              const t = f * i(day);
              setAt(list.reduce((a, b) => (Math.abs(i(b.day) - t) < Math.abs(i(a.day) - t) ? b : a)));
            }}
            draw={(w) => {
              const x = scale(0, Math.max(1, i(day)), 5, w - 6);
              const y = scale(...bounds(m, v), 35, 5);
              const end = at ?? list[list.length - 1];
              return (
                <>
                  <Line d={path(list.map((p) => [x(i(p.day)), y(p.v)]))} color={m.color} />
                  <Dot x={x(i(end.day))} y={y(end.v)} color={m.color} />
                </>
              );
            }}
          />
        )}
      </div>
    </Tile>
  );
}

function SleepTile({ day, open }: { day: string; open: (id: string) => void }) {
  const s = dayOf(day).sleep;
  if (!s) return null;
  return (
    <Tile wide label={`Sleep: ${hm(s.total)}. Open its trend`} open={() => open('sleep')}>
      <Head icon="moon" color="var(--fit-sleep)" name="Sleep" right={`${fmtTime(s.from)} – ${fmtTime(s.to)}`} />
      <span className="ft-v">
        <b>{hm(s.total)}</b>
        {s.need && <small>of {hm(s.need)}</small>}
        {s.score && (
          <small className="ft-r">
            Score <em>{s.score}</em>
            {s.grade && ` · ${words(s.grade)}`}
          </small>
        )}
      </span>
      <Shares
        parts={[
          { name: 'Deep', color: 'var(--fit-deep)', v: s.deep ?? 0 },
          { name: 'Light', color: 'var(--fit-light)', v: s.light ?? 0 },
          { name: 'REM', color: 'var(--fit-rem)', v: s.rem ?? 0 },
          { name: 'Awake', color: 'var(--fit-awake)', v: s.awake ?? 0 },
        ]}
      />
      <Facts list={[s.hr && ['bpm', s.hr], s.breath && ['breaths a minute', s.breath], s.stress !== undefined && ['stress', s.stress], s.wakes !== undefined && [s.wakes === 1 ? 'time awake' : 'times awake', s.wakes], s.nap && ['nap', hm(s.nap)]]} />
    </Tile>
  );
}

/** A curve over the day with its hours. `say` hears the time and number under the pointer. */
function DayCurve({ list, color, lo, hi, marks, say, fill, rest, label }: { list: [number, number][]; color: string; lo: number; hi: number; marks: number[]; say: (at: [number, number] | null) => void; fill?: boolean; rest?: number; label: string }) {
  const h = 118;
  const left = 26;
  const base = h - 18;
  return (
    <Plot
      h={h}
      label={label}
      move={(f, w) => {
        if (f === null || !list.length) return say(null);
        const m = ((f * w - left) / (w - left)) * 1440;
        say(list.reduce((a, b) => (Math.abs(b[0] - m) < Math.abs(a[0] - m) ? b : a)));
      }}
      draw={(w) => {
        const x = scale(0, 1440, left, w);
        const y = scale(lo, hi, base, 4);
        const pts = thin(list, w - left).map(([m, v]): [number, number] => [x(m), y(v)]);
        const end = pts[pts.length - 1];
        return (
          <>
            {marks.map((v) => (
              <g key={v}>
                <path className="gr" d={`M${left} ${r1(y(v))}H${w}`} />
                <text x={left - 7} y={r1(y(v) + 4)} textAnchor="end">
                  {v}
                </text>
              </g>
            ))}
            {rest !== undefined && <path className="goal" d={`M${left} ${r1(y(rest))}H${w}`} />}
            {fill && end && <path d={`${path(pts)}L${r1(end[0])} ${base}L${r1(pts[0][0])} ${base}z`} style={{ fill: color }} opacity={0.14} />}
            <Line d={path(pts)} color={color} />
            {end && <Dot x={Math.min(end[0], w - 5)} y={end[1]} color={color} />}
            {[0, 360, 720, 1080, 1440].map((m) => (
              <text key={m} x={r1(x(m))} y={h - 3} textAnchor={m === 0 ? 'start' : m === 1440 ? 'end' : 'middle'}>
                {m === 1440 ? '24:00' : fmtTime(m)}
              </text>
            ))}
          </>
        );
      }}
    />
  );
}

function BatteryTile({ day, today, open }: { day: string; today: string; open: (id: string) => void }) {
  const s = dayOf(day).sum;
  const [at, setAt] = useState<[number, number] | null>(null);
  if (s?.bbHigh === undefined) return null;
  const now = day === today && s.bbNow !== undefined;
  const wake = dayOf(day).moving?.wake;
  return (
    <Tile wide label="Body Battery. Open its trend" open={() => open('battery')}>
      <Head icon="battery" color="var(--fit-energy)" name="Body Battery" right={at ? `${fmtTime(at[0])} · ${at[1]}` : `highest ${s.bbHigh}, lowest ${s.bbLow ?? '–'}`} />
      <Big v={now ? s.bbNow : s.bbHigh} unit={now ? 'now' : 'highest'} />
      <div className="ft-c">
        <DayCurve list={curvesOf(day)?.batt ?? []} color="var(--fit-energy)" lo={0} hi={100} marks={[0, 50, 100]} say={setAt} fill label={`Body Battery over the day, from ${s.bbLow ?? 0} to ${s.bbHigh}`} />
      </div>
      <Facts list={[s.bbIn && ['charged', `+${s.bbIn}`], s.bbOut && ['used', `−${s.bbOut}`], wake && ['on waking up', wake]]} />
    </Tile>
  );
}

function HeartTile({ day, open }: { day: string; open: (id: string) => void }) {
  const s = dayOf(day).sum;
  const [at, setAt] = useState<[number, number] | null>(null);
  if (!s?.hrHigh || !s.hrLow) return null;
  const lo = Math.min(40, Math.floor(s.hrLow / 10) * 10);
  const hi = Math.max(120, Math.ceil(s.hrHigh / 20) * 20);
  return (
    <Tile wide label="Heart rate. Open the trend of the resting heart rate" open={() => open('rhr')}>
      <Head icon="heart" color="var(--fit-heart)" name="Heart rate" right={at ? `${fmtTime(at[0])} · ${at[1]} bpm` : `highest ${s.hrHigh}, lowest ${s.hrLow}`} />
      <Big v={s.rhr ?? '–'} unit="bpm resting" />
      <div className="ft-c">
        <DayCurve list={curvesOf(day)?.heart ?? []} color="var(--fit-heart)" lo={lo} hi={hi} marks={[60, 120, 180].filter((v) => v >= lo && v <= hi)} say={setAt} rest={s.rhr} label={`Heart rate over the day, from ${s.hrLow} to ${s.hrHigh}`} />
      </div>
    </Tile>
  );
}

/** Stress: the number of the day, and how long it was low, medium and high. */
function StressTile({ day, open }: { day: string; open: (id: string) => void }) {
  const s = dayOf(day).sum;
  if (s?.stress === undefined) return null;
  const c = (k: number) => shade('var(--fit-stress)', k);
  return (
    <Tile wide label={`Stress: ${s.stress}. Open its trend`} open={() => open('stress')}>
      <Head icon="wave" color="var(--fit-stress)" name="Stress" right={s.stressMax !== undefined ? `highest ${s.stressMax}` : undefined} />
      <Big v={s.stress} unit="average" />
      <Shares
        parts={[
          { name: 'Rest', color: c(26), v: s.rest ?? 0 },
          { name: 'Low', color: c(50), v: s.low ?? 0 },
          { name: 'Medium', color: c(75), v: s.medium ?? 0 },
          { name: 'High', color: c(100), v: s.high ?? 0 },
        ]}
      />
      <Facts list={[dayOf(day).moving?.sitting !== undefined && ['sitting', hm(dayOf(day).moving!.sitting!)], s.moved !== undefined && ['moving', hm(s.moved)]]} />
    </Tile>
  );
}

/** Seven columns, Monday to Sunday, of the week of the day. */
function WeekCols({ day, of, color, label }: { day: string; of: (d: string) => number; color: string; label: string }) {
  const start = mondayOf(day);
  const v = DAY_SHORT.map((_, i) => of(addDays(start, i)));
  const hi = Math.max(...v, 1);
  return (
    <Plot
      h={58}
      label={label}
      draw={(w) => {
        const step = w / 7;
        const bw = Math.min(24, step - 4);
        const y = scale(0, hi, 42, 3);
        return (
          <>
            <path className="gr" d={`M0 42.5H${w}`} />
            {v.map((n, i) => n > 0 && <Col key={i} x={step * i + (step - bw) / 2} y={y(n)} w={bw} base={42} color={color} dim={addDays(start, i) !== day} />)}
            {DAY_SHORT.map((n, i) => (
              <text key={n} x={r1(step * (i + 0.5))} y={55} textAnchor="middle">
                {n[0]}
              </text>
            ))}
          </>
        );
      }}
    />
  );
}

function MinutesTile({ day, open }: { day: string; open: (id: string) => void }) {
  if (intensity(day) === undefined) return null;
  const start = mondayOf(day);
  const sum = DAY_SHORT.map((_, i) => addDays(start, i)).reduce((s, d) => s + (d <= day ? (intensity(d) ?? 0) : 0), 0);
  const goal = dayOf(day).sum?.minutesGoal;
  return (
    <Tile label={`Intensity minutes this week: ${sum}. Open the trend`} open={() => open('minutes')}>
      <Head icon="bolt" color="var(--fit-move)" name="Intensity" />
      <Big v={sum} unit="min" />
      <span className="ft-s">{goal ? `of ${goal} in the week` : 'in the week'}</span>
      <div className="ft-c">
        <WeekCols day={day} of={(d) => (d <= day ? (intensity(d) ?? 0) : 0)} color="var(--fit-move)" label="Intensity minutes on each day of the week" />
      </div>
    </Tile>
  );
}

function WeekTile({ day, open }: { day: string; open: (id: string) => void }) {
  const start = mondayOf(day);
  const upTo = (d: string) => (d <= day ? activitiesOf(d) : []);
  const list = DAY_SHORT.flatMap((_, i) => upTo(addDays(start, i)));
  if (!list.length) return null;
  const time = list.reduce((s, a) => s + a.len, 0);
  const run = list.filter(isRun).reduce((s, a) => s + (a.far ?? 0), 0);
  const load = list.reduce((s, a) => s + (a.load ?? 0), 0);
  return (
    <Tile label={`Activities in the week: ${list.length}, ${hm(time)}. Open the trend`} open={() => open('time')}>
      <Head icon="clock" color="var(--fit-move)" name="Week" />
      <Big v={hm(time)} />
      <span className="ft-s">{[run ? `${km(run)} km run` : `${list.length} ${list.length === 1 ? 'activity' : 'activities'}`, load && `load ${many(load)}`].filter(Boolean).join(' · ')}</span>
      <div className="ft-c">
        <WeekCols day={day} of={(d) => upTo(d).reduce((s, a) => s + a.len, 0)} color="var(--fit-move)" label="Activity time on each day of the week" />
      </div>
    </Tile>
  );
}

/** Minutes for a kilometre, or kilometres an hour for what is not on foot. */
function pace(a: Activity): [string, string] | null {
  if (!a.speed || !a.far) return null;
  if (!isRun(a) && !/walking|hiking/.test(a.kind)) return ['km/h', one(a.speed * 3.6)];
  const s = Math.round(1000 / a.speed);
  return ['/km', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`];
}

const clock = (min: number): string => {
  const s = Math.round(min * 60);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};

const ZONE_SHADES = [30, 45, 62, 80, 100];

/** An activity: its few numbers and the heart rate zones; a click shows all the others. */
function ActivityTile({ a }: { a: Activity }) {
  const [all, setAll] = useState(false);
  const zones = useSignal(state).zones;
  const moves = (a.exercises ?? []).filter((e) => e.name !== 'UNKNOWN');
  return (
    <Tile wide label={`${a.name}, ${hm(a.len)}`} expanded={all} open={() => setAll(!all)}>
      <Head icon={iconOf(a)} color="var(--fit-move)" name={a.name} right={fmtTime(a.at)} />
      <Big v={a.far ? `${km(a.far)} km` : hm(a.len)} />
      <Facts list={[a.far && ['time', clock(a.len)], pace(a), a.hr && ['bpm', a.hr], a.kcal && ['kcal', many(a.kcal)], a.load && ['load', a.load], a.aerobic && ['aerobic', a.aerobic], a.best && ['record', 'A']]} />
      <Shares above={0.5} parts={(a.zones ?? []).map((s, i) => ({ name: `Zone ${i + 1}`, color: shade('var(--fit-heart)', ZONE_SHADES[i]), v: s / 60, tip: zones ? `From ${zones[i]} bpm` : undefined }))} />
      {all && (
        <Facts
          list={[
            ['', words(a.kind)],
            a.effect && ['effect', words(a.effect)],
            a.anaerobic && ['anaerobic', a.anaerobic],
            a.hrMax && ['bpm highest', a.hrMax],
            a.moving && Math.abs(a.moving - a.len) > 0.2 && ['moving', clock(a.moving)],
            a.speedMax && ['km/h highest', one(a.speedMax * 3.6)],
            a.cadence && [isRun(a) ? 'steps a minute' : 'cadence', a.cadence],
            a.stride && ['m stride', a.stride],
            a.contact && ['ms on the ground', a.contact],
            a.bounce && ['cm up and down', a.bounce],
            a.power && ['W', a.power],
            a.powerNorm && ['W normalised', a.powerNorm],
            a.powerMax && ['W highest', a.powerMax],
            a.climb && ['m up', many(a.climb)],
            a.descent && ['m down', many(a.descent)],
            a.steps && ['steps', many(a.steps)],
            a.sets && [a.sets === 1 ? 'set' : 'sets', a.sets],
            a.reps && ['repeats', a.reps],
            a.breath && ['breaths a minute', a.breath],
            !!(a.moderate || a.vigorous) && ['intensity min', (a.moderate ?? 0) + 2 * (a.vigorous ?? 0)],
            a.water && ['ml sweat', many(a.water)],
            a.bb !== undefined && ['Body Battery', String(a.bb).replace('-', '−')],
            a.vo2 && ['VO2 max', a.vo2],
          ]}
        />
      )}
      {all && moves.length > 0 && (
        <div className="ft-key">
          {moves.map((e, i) => (
            <span key={i}>
              {words(e.name)} <em>{[e.sets > 1 && `${e.sets} sets`, e.reps && `${e.reps} repeats`, e.kg && `${e.kg} kg`].filter(Boolean).join(', ')}</em>
            </span>
          ))}
        </div>
      )}
    </Tile>
  );
}

const join = (...parts: (string | number | false | undefined)[]): string => parts.filter(Boolean).join(' · ');

export function DayCards({ day, today, openTrend: open }: { day: string; today: string; openTrend: (id: string) => void }) {
  const { hidden } = useSignal(prefs);
  if (!hasDay(day)) return <p className="ft-none">Nothing from your watch on this day.</p>;
  const { sum: s, hrv, food } = dayOf(day);
  const [sleep, heart, energy, moves, body] = (['sleep', 'heart', 'energy', 'moves', 'body'] as const).map((g) => !hidden.includes(g));
  return (
    <div className="ft-tiles">
      {sleep && <SleepTile day={day} open={open} />}
      {energy && <StressTile day={day} open={open} />}
      {energy && <BatteryTile day={day} today={today} open={open} />}
      {heart && <HeartTile day={day} open={open} />}
      {moves && activitiesOf(day).map((a) => <ActivityTile key={a.id} a={a} />)}
      {heart && hrv?.avg && <Small id="hrv" day={day} unit="ms" rest={join(hrv.status && words(hrv.status), hrv.week && `7 days: ${hrv.week}`)} open={open} />}
      {heart && s?.rhr && <Small id="rhr" name="Resting heart" day={day} unit="bpm" open={open} />}
      {moves && s?.steps !== undefined && <Small id="steps" day={day} goal={s.goal} rest={join(s.goal && `of ${many(s.goal)}`, s.far && `${km(s.far)} km`)} open={open} />}
      {moves && <MinutesTile day={day} open={open} />}
      {moves && <WeekTile day={day} open={open} />}
      {moves && s?.active !== undefined && <Small id="active" name="Calories" day={day} unit="kcal active" rest={s.kcal && `${many(s.kcal)} in all`} open={open} />}
      {moves && s?.floors !== undefined && <Small id="floors" day={day} goal={s.floorsGoal} rest={join(s.floorsGoal && `of ${s.floorsGoal}`, s.floorsDown !== undefined && `${s.floorsDown} down`)} open={open} />}
      {energy && s?.breath && <Small id="breath" day={day} unit="a minute" rest={s.breathLow && s.breathHigh && `${s.breathLow} to ${s.breathHigh}`} open={open} />}
      {energy && s?.oxygen && <Small id="oxygen" day={day} unit="%" rest={s.oxygenLow && `lowest ${s.oxygenLow} %`} open={open} />}
      {body && <Rare id="vo2" day={day} open={open} />}
      {body && (
        <Rare
          id="age"
          day={day}
          open={open}
          rest={(at) => {
            const a = dayOf(at).age;
            return join(a?.real && `you are ${a.real}`, a?.best && `can be ${a.best}`);
          }}
        />
      )}
      {body && (
        <Rare
          id="weight"
          day={day}
          unit="kg"
          open={open}
          rest={(at) => {
            const w = dayOf(at).weight;
            return join(at !== day && shortDay(at), w?.bmi && `BMI ${w.bmi}`, w?.fat && `${w.fat} % fat`, w?.muscle && `${w.muscle} kg muscle`);
          }}
        />
      )}
      {body && s?.water && <Small id="water" day={day} unit="ml" goal={s.waterGoal} rest={s.waterGoal && `of ${many(s.waterGoal)}`} open={open} />}
      {body && food?.kcal && <Small id="food" day={day} unit="kcal" goal={food.goal} rest={join(food.protein && `${food.protein} g protein`, food.carbs && `${food.carbs} g carbs`, food.fat && `${food.fat} g fat`)} open={open} />}
    </div>
  );
}
