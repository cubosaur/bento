/* Garmin Connect, read with the person's own key (Garmin's Personal API). Only reading: the API has no
 * way to change anything at Garmin.
 *
 * This file asks Garmin and turns its answers into the small shapes Bento keeps and draws (the
 * page imports the types only). What is left out on purpose: who the person is, the places of an
 * activity, the ids of devices. The routes and the tables: worker/index.ts, "fitness". */

// ---------- what Bento keeps ----------

/** A day. Times are minutes from its midnight (a night before it: negative), lengths minutes. */
export interface DaySum {
  steps?: number;
  goal?: number;
  /** Metres. */
  far?: number;
  floors?: number;
  floorsDown?: number;
  floorsGoal?: number;
  kcal?: number;
  active?: number;
  resting?: number;
  hrLow?: number;
  hrHigh?: number;
  rhr?: number;
  /** Intensity minutes, and the goal of a week. */
  moderate?: number;
  vigorous?: number;
  minutesGoal?: number;
  stress?: number;
  stressMax?: number;
  /** How long at rest, with low, medium and high stress, and moving (nothing is measured then). */
  rest?: number;
  low?: number;
  medium?: number;
  high?: number;
  moved?: number;
  bbLow?: number;
  bbHigh?: number;
  bbIn?: number;
  bbOut?: number;
  bbNow?: number;
  breath?: number;
  breathLow?: number;
  breathHigh?: number;
  oxygen?: number;
  oxygenLow?: number;
  /** Millilitres. */
  water?: number;
  waterGoal?: number;
  /** The day has data until this minute. */
  until?: number;
  /** What changed Body Battery: the night, an activity, a rest. */
  events?: { kind: string; at: number; len: number; bb: number }[];
}

export interface Night {
  from: number;
  to: number;
  total: number;
  deep?: number;
  light?: number;
  rem?: number;
  awake?: number;
  nap?: number;
  wakes?: number;
  score?: number;
  /** EXCELLENT, GOOD, FAIR, POOR. */
  grade?: string;
  need?: number;
  stress?: number;
  hr?: number;
  breath?: number;
  breathLow?: number;
  breathHigh?: number;
  /** The next night: how long, and when to go to bed (minutes from the midnight before it). */
  nextNeed?: number;
  bedFrom?: number;
  bedTo?: number;
}

export interface Hrv {
  avg?: number;
  week?: number;
  high?: number;
  /** The balanced range of the person, as Garmin has it. */
  low?: number;
  up?: number;
  status?: string;
}

export interface Parts {
  sum?: DaySum;
  sleep?: Night;
  hrv?: Hrv;
  age?: { age: number; real?: number; best?: number };
  vo2?: { run?: number; bike?: number };
  weight?: { kg: number; bmi?: number; fat?: number; water?: number; muscle?: number; bone?: number };
  food?: { kcal?: number; goal?: number; protein?: number; carbs?: number; fat?: number };
  moving?: { sitting?: number; active?: number; very?: number; wake?: number };
}

/** The curves of a day: [minute, value]. */
export interface Curves {
  heart?: [number, number][];
  hrv?: [number, number][];
  batt?: [number, number][];
  oxygen?: [number, number][];
}

export interface Activity {
  id: string;
  day: string;
  name: string;
  /** The kind as Garmin names it: "treadmill_running", "strength_training". */
  kind: string;
  at: number;
  len: number;
  moving?: number;
  /** Metres. */
  far?: number;
  kcal?: number;
  hr?: number;
  hrMax?: number;
  load?: number;
  aerobic?: number;
  anaerobic?: number;
  effect?: string;
  steps?: number;
  /** Metres a second. */
  speed?: number;
  speedMax?: number;
  cadence?: number;
  power?: number;
  powerMax?: number;
  powerNorm?: number;
  climb?: number;
  descent?: number;
  stride?: number;
  contact?: number;
  bounce?: number;
  breath?: number;
  water?: number;
  bb?: number;
  moderate?: number;
  vigorous?: number;
  vo2?: number;
  sets?: number;
  reps?: number;
  exercises?: { name: string; sets: number; reps: number; kg?: number }[];
  /** Seconds in each of the five heart rate zones. */
  zones?: number[];
  best?: boolean;
}

// ---------- reading what Garmin sends ----------

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const num = (v: unknown, digits = 0): number | undefined => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
/** Garmin says "nothing measured" with a number below zero. */
const pos = (v: unknown, digits = 0): number | undefined => {
  const n = num(v, digits);
  return n === undefined || n < 0 ? undefined : n;
};
/** A number where zero means that there is none. */
const some = (v: unknown, digits = 0): number | undefined => pos(v, digits) || undefined;
const word = (v: unknown): string | undefined => (typeof v === 'string' && v && v !== 'NONE' ? v.slice(0, 80) : undefined);
/** A length in minutes, from one in seconds or milliseconds. */
const length = (v: unknown, unit: number): number | undefined => (typeof v === 'number' && v >= 0 ? Math.round(v / unit) : undefined);
const times = (v: unknown, by: number): number | undefined => (typeof v === 'number' ? v * by : undefined);
const dayOf = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/** Without what is not there. */
function pack<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

/** A time of Garmin in milliseconds: a number, "2026-03-01T08:00:00.0" or "2026-03-01 08:00:00". */
function ms(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  const t = Date.parse(`${v.replace(' ', 'T').replace(/Z$/, '')}Z`);
  return Number.isNaN(t) ? null : t;
}
/** The minute of a day, from a time that is local already. */
function minute(day: string, local: unknown): number | undefined {
  const t = ms(local);
  return t === null ? undefined : Math.round((t - Date.parse(`${day}T00:00:00Z`)) / 60_000);
}

export function readDays(answer: unknown): [string, DaySum][] {
  const out: [string, DaySum][] = [];
  for (const d of list(obj(answer).data)) {
    const day = dayOf(d.calendarDate);
    if (!day || d.includesWellnessData === false) continue;
    const move = obj(d.movement);
    const steps = obj(move.steps);
    const up = obj(move.floorsAscended);
    const kcal = obj(d.calories);
    const heart = obj(d.heartRate);
    const hard = obj(d.intensityMinutes);
    const stress = obj(d.stress);
    const bb = obj(d.bodyBattery);
    const water = obj(d.hydration);
    const breath = obj(d.respiration);
    const ox = obj(d.pulseOx);
    const events = list(bb.activityEvents).flatMap((e) => {
      const at = minute(day, e.eventStartTimeLocal ?? e.eventStartTimeGmt);
      const by = num(e.bodyBatteryImpact);
      return at === undefined || by === undefined ? [] : [{ kind: word(e.eventType) ?? '', at, len: length(e.durationInMillis, 60_000) ?? 0, bb: by }];
    });
    out.push([
      day,
      pack<DaySum>({
        steps: pos(steps.value),
        goal: some(steps.goal),
        far: pos(steps.distanceInMeters),
        floors: pos(up.value),
        floorsDown: pos(obj(move.floorsDescended).value),
        floorsGoal: some(up.goal),
        kcal: some(kcal.burnedTotal),
        active: pos(kcal.burnedActive),
        resting: some(kcal.burnedResting),
        hrLow: some(heart.minValue),
        hrHigh: some(heart.maxValue),
        rhr: some(heart.restingValue),
        moderate: pos(hard.moderate),
        vigorous: pos(hard.vigorous),
        minutesGoal: some(hard.goal),
        stress: pos(stress.avgLevel),
        stressMax: pos(stress.maxLevel),
        rest: length(stress.restDurationInMillis, 60_000),
        low: length(stress.lowStressDurationInMillis, 60_000),
        medium: length(stress.mediumStressDurationInMillis, 60_000),
        high: length(stress.highStressDurationInMillis, 60_000),
        moved: length(stress.activityDurationInMillis, 60_000),
        bbLow: pos(bb.minValue),
        bbHigh: pos(bb.maxValue),
        bbIn: pos(bb.chargedValue),
        bbOut: pos(bb.drainedValue),
        bbNow: pos(bb.latestValue),
        breath: some(breath.avgValue),
        breathLow: some(breath.minValue),
        breathHigh: some(breath.maxValue),
        oxygen: some(ox.avgValue),
        oxygenLow: some(ox.minValue),
        water: some(water.consumedInMl ?? water.consumedInFractionalMl),
        waterGoal: some(water.goalInMl),
        until: minute(day, obj(d.wellnessChronology).endTimestampLocal),
        events: events.length ? events : undefined,
      }),
    ]);
  }
  return out;
}

export function readNights(answer: unknown): [string, Night][] {
  const out: [string, Night][] = [];
  for (const d of list(answer)) {
    const day = dayOf(d.calendarDate);
    const total = length(d.sleepTimeSeconds, 60);
    if (!day || !total) continue;
    const from = minute(day, d.sleepStartTimestampLocal);
    const to = minute(day, d.sleepEndTimestampLocal);
    if (from === undefined || to === undefined) continue;
    const overall = obj(obj(d.sleepScores).overall);
    const next = obj(d.nextSleepNeed);
    out.push([
      day,
      pack<Night>({
        from,
        to,
        total,
        deep: length(d.deepSleepSeconds, 60),
        light: length(d.lightSleepSeconds, 60),
        rem: length(d.remSleepSeconds, 60),
        awake: length(d.awakeSleepSeconds, 60),
        nap: some(length(d.napTimeSeconds, 60)),
        wakes: pos(d.awakeCount),
        score: some(overall.value),
        grade: word(overall.qualifierKey),
        need: some(obj(d.sleepNeed).actual),
        stress: pos(d.avgSleepStress),
        hr: some(d.avgHeartRate),
        breath: some(d.averageRespirationValue),
        breathLow: some(d.lowestRespirationValue),
        breathHigh: some(d.highestRespirationValue),
        nextNeed: some(next.actual),
        bedFrom: num(next.recommendedBedtimeStartMins),
        bedTo: num(next.recommendedBedtimeEndMins),
      }),
    ]);
  }
  return out;
}

export function readHrv(answer: unknown): [string, Hrv][] {
  return list(obj(answer).hrvSummaries).flatMap((d): [string, Hrv][] => {
    const day = dayOf(d.calendarDate);
    const base = obj(d.baseline);
    const avg = some(d.lastNightAvg);
    if (!day || !avg) return [];
    return [[day, pack<Hrv>({ avg, week: some(d.weeklyAvg), high: some(d.lastNight5MinHigh), low: some(base.balancedLow), up: some(base.balancedUpper), status: word(d.status) })]];
  });
}

/** A curve: its times are GMT, and the answer says where the person was (its start in both). */
function curve(day: string, answer: unknown, values: unknown): [number, number][] {
  const a = obj(answer);
  const gmt = ms(a.startTimestampGMT);
  const here = ms(a.startTimestampLocal);
  const shift = gmt !== null && here !== null ? here - gmt : 0;
  const out: [number, number][] = [];
  for (const row of Array.isArray(values) ? (values as unknown[]) : []) {
    if (!Array.isArray(row)) continue;
    const [t, v] = row as unknown[];
    if (typeof t === 'number' && typeof v === 'number' && v > 0) out.push([minute(day, t + shift)!, Math.round(v)]);
  }
  return out;
}

/** Garmin gives the lowest and the highest of each part of the day, in the order they came. */
export function readBattery(answer: unknown): [string, [number, number][]][] {
  return list(answer).flatMap((d): [string, [number, number][]][] => {
    const day = dayOf(d.date);
    const points = day ? curve(day, d, d.bodyBatteryValuesArray) : [];
    return day && points.length ? [[day, points]] : [];
  });
}

export const readHeart = (day: string, answer: unknown) => curve(day, answer, obj(answer).heartRateValues);
export const readOxygen = (day: string, answer: unknown) => curve(day, answer, obj(answer).spO2HourlyAverages);

export function readHrvNight(day: string, answer: unknown): [number, number][] {
  return list(obj(answer).hrvReadings).flatMap((r): [number, number][] => {
    const at = minute(day, r.readingTimeLocal);
    const v = some(r.hrvValue);
    return at === undefined || !v ? [] : [[at, v]];
  });
}

export function readAge(answer: unknown): NonNullable<Parts['age']> | null {
  const a = obj(answer);
  const age = some(a.fitnessAge, 1);
  return age ? pack({ age, real: some(a.chronologicalAge), best: some(a.achievableFitnessAge, 1) }) : null;
}

export function readVo2(answer: unknown): [string, NonNullable<Parts['vo2']>][] {
  return list(answer).flatMap((d): [string, NonNullable<Parts['vo2']>][] => {
    const run = obj(d.generic);
    const bike = obj(d.cycling);
    const day = dayOf(run.calendarDate) ?? dayOf(bike.calendarDate);
    const v = pack({ run: some(run.vo2MaxPreciseValue, 1), bike: some(bike.vo2MaxPreciseValue, 1) });
    return day && (v.run || v.bike) ? [[day, v]] : [];
  });
}

export function readWeight(answer: unknown): [string, NonNullable<Parts['weight']>][] {
  const kilos = (v: unknown) => some(times(v, 0.001), 1);
  return list(obj(answer).dailyWeightSummaries).flatMap((d): [string, NonNullable<Parts['weight']>][] => {
    const day = dayOf(d.summaryDate);
    const w = obj(d.latestWeight);
    const kg = kilos(w.weight);
    return day && kg ? [[day, pack({ kg, bmi: some(w.bmi, 1), fat: some(w.bodyFat, 1), water: some(w.bodyWater, 1), muscle: kilos(w.muscleMass), bone: kilos(w.boneMass) })]] : [];
  });
}

export function readFood(answer: unknown): NonNullable<Parts['food']> | null {
  const a = obj(answer);
  const c = obj(a.dailyNutritionContent);
  const f = pack({ kcal: some(c.calories), protein: some(c.protein), carbs: some(c.carbs), fat: some(c.fat) });
  return Object.keys(f).length ? pack({ ...f, goal: some(obj(a.dailyNutritionGoals).calories) }) : null;
}

export function readMoving(answer: unknown): NonNullable<Parts['moving']> | null {
  const a = obj(answer);
  const m = pack({ sitting: length(a.sedentarySeconds, 60), active: length(a.activeSeconds, 60), very: length(a.highlyActiveSeconds, 60), wake: some(a.bodyBatteryAtWakeTime) });
  return Object.keys(m).length ? m : null;
}

/** Where each of the five heart rate zones starts, and the highest heart rate. */
export function readZones(answer: unknown): number[] | null {
  const all = list(answer);
  const z = all.find((x) => x.sport === 'DEFAULT') ?? all[0];
  if (!z) return null;
  const out = [...[1, 2, 3, 4, 5].map((i) => some(z[`zone${i}Floor`])), some(z.maxHeartRateUsed)];
  return out.every((n) => n !== undefined) ? (out as number[]) : null;
}

export function readActivities(answer: unknown): Activity[] {
  return list(answer).flatMap((a): Activity[] => {
    const day = dayOf(a.startTimeLocal);
    const at = day ? minute(day, a.startTimeLocal) : undefined;
    if (!day || at === undefined || typeof a.activityId !== 'number') return [];
    const zones = [1, 2, 3, 4, 5].map((i) => pos(a[`hrTimeInZone_${i}`]) ?? 0);
    const exercises = list(a.summarizedExerciseSets).map((e) => pack({ name: word(e.category) ?? 'UNKNOWN', sets: pos(e.sets) ?? 0, reps: pos(e.reps) ?? 0, kg: some(times(e.maxWeight, 0.001), 1) }));
    return [
      pack<Activity>({
        id: String(a.activityId),
        day,
        name: typeof a.activityName === 'string' && a.activityName.trim() ? a.activityName.trim().slice(0, 120) : 'Activity',
        kind: word(obj(a.activityType).typeKey) ?? 'other',
        at,
        len: pos(times(a.duration, 1 / 60), 1) ?? 0,
        moving: some(times(a.movingDuration, 1 / 60), 1),
        far: some(a.distance),
        kcal: some(a.calories),
        hr: some(a.averageHR),
        hrMax: some(a.maxHR),
        load: some(a.activityTrainingLoad),
        aerobic: some(a.aerobicTrainingEffect, 1),
        anaerobic: some(a.anaerobicTrainingEffect, 1),
        effect: word(a.trainingEffectLabel),
        steps: some(a.steps),
        speed: some(a.averageSpeed, 3),
        speedMax: some(a.maxSpeed, 3),
        cadence: some(a.averageRunningCadenceInStepsPerMinute ?? a.averageBikingCadenceInRevPerMinute),
        power: some(a.avgPower),
        powerMax: some(a.maxPower),
        powerNorm: some(a.normPower),
        climb: some(a.elevationGain),
        descent: some(a.elevationLoss),
        stride: some(times(a.avgStrideLength, 0.01), 2),
        contact: some(a.avgGroundContactTime),
        bounce: some(a.avgVerticalOscillation, 1),
        breath: some(a.avgRespirationRate),
        water: some(a.waterEstimated),
        bb: num(a.differenceBodyBattery),
        moderate: some(a.moderateIntensityMinutes),
        vigorous: some(a.vigorousIntensityMinutes),
        vo2: some(a.vO2MaxValue),
        sets: some(a.activeSets),
        reps: some(a.totalReps),
        exercises: exercises.length ? exercises : undefined,
        zones: zones.some(Boolean) ? zones : undefined,
        best: a.isPR === true || a.pr === true || undefined,
      }),
    ];
  });
}

// ---------- asking Garmin ----------

export const GARMIN = 'https://personal.connectapi.garmin.com';

/** Garmin did not give what was asked. `status` 0: not reached. The words are for the person, and
 *  hold nothing of the key, the token or an answer. */
export class GarminError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function ask(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new GarminError(0, 'Garmin could not be reached');
  }
}

/** A token of 24 hours for the key. It comes as bare text (a JWT), not as JSON as Garmin's page
 *  has it. */
export async function garminToken(host: string, key: string): Promise<{ token: string; ends: number }> {
  const res = await ask(`${host}/personalapitoken-service/personal-api/personal-api-key/token`, { method: 'POST', headers: { Authorization: `ApiKey ${key}` } });
  if (res.status === 401 || res.status === 403) throw new GarminError(401, 'Garmin does not take this key: it is wrong, has ended or was deleted');
  if (!res.ok) throw new GarminError(res.status, `Garmin answered ${res.status}`);
  const token = (await res.text()).trim();
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new GarminError(502, 'Garmin sent no token for this key');
  // When it ends is in the token. (Not there: asked for again after half a day.)
  let ends = Date.now() + 12 * 3600_000;
  try {
    const exp = (JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown }).exp;
    if (typeof exp === 'number') ends = exp * 1000;
  } catch {
    /* as above */
  }
  return { token, ends };
}

/** One question. Null: Garmin has nothing for it. */
export async function garminGet(host: string, token: string, path: string): Promise<unknown> {
  const res = await ask(host + path, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  if (res.status === 204 || res.status === 404) return null;
  if (res.status === 401) throw new GarminError(401, 'Garmin ended the sign-in of Bento');
  // (Not given to this key: only this one is missing, the key is good.)
  if (res.status === 403) throw new GarminError(403, 'Garmin does not give this to Bento');
  if (res.status === 429) throw new GarminError(429, 'Garmin asks Bento to wait');
  if (!res.ok) throw new GarminError(res.status, `Garmin answered ${res.status}`);
  const said = await res.text();
  if (!said) return null;
  try {
    return JSON.parse(said) as unknown;
  } catch {
    // (Not the error itself: it shows what it could not read.)
    throw new GarminError(502, 'Garmin sent something that cannot be read');
  }
}
