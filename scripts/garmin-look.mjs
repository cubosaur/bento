// What Garmin's Personal API gives for this account: node scripts/garmin-look.mjs
//
// Asks each address once (read only), says which of them answer and which fields they have, and
// keeps the answers as JSON in .wrangler/garmin/ (not in git). It never prints the key, the token
// or a value. The key: the Personal API key of a Garmin Connect account.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HOST = 'https://personal.connectapi.garmin.com';
// The place Garmin's own client reads it from too.
const KEY_FILE = join(homedir(), '.config', 'garmin', 'connect-personal-api-key');
const OUT = join(import.meta.dirname, '..', '.wrangler', 'garmin');

let key = '';
try {
  key = readFileSync(KEY_FILE, 'utf8').trim();
} catch {
  // (The message below.)
}
if (!key) {
  console.error(`No Garmin key in ${KEY_FILE}. It is the Personal API key of a Garmin Connect account.`);
  process.exit(1);
}

const pad = (n) => String(n).padStart(2, '0');
const day = (back) => {
  const d = new Date();
  d.setDate(d.getDate() - back);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const answer = await fetch(`${HOST}/personalapitoken-service/personal-api/personal-api-key/token`, {
  method: 'POST',
  headers: { Authorization: `ApiKey ${key}` },
  signal: AbortSignal.timeout(20_000),
});
if (!answer.ok) {
  console.error(`Garmin did not take the key (${answer.status}). It may have ended or been deleted.`);
  process.exit(1);
}
// The token comes as bare text (a JWT), not as JSON as Garmin's page says. It is read as text and
// never parsed unguarded: the error of JSON.parse shows what it could not read.
const said = (await answer.text()).trim();
let token = '';
if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(said)) token = said;
else {
  try {
    token = JSON.parse(said).access_token ?? '';
  } catch {
    // (The message below.)
  }
}
if (!token) {
  console.error('Garmin took the key but sent no token.');
  process.exit(1);
}

const y = day(1);
const week = day(7);
const ASK = {
  sleep: `/sleep-service/sleep/dailySleep?date=${y}`,
  'sleep-week': `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${week}&endDate=${y}`,
  hrv: `/hrv-service/hrv/${y}`,
  'hrv-week': `/hrv-service/hrv/daily/${week}/${y}`,
  heart: `/wellness-service/wellness/dailyHeartRate?date=${y}`,
  'body-battery': `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${y}&endDate=${y}`,
  'days-week': `/usersummary-service/v2/dailysummaries?startDate=${week}&endDate=${y}`,
  'stress-week': `/usersummary-service/stats/stress/daily/${week}/${y}`,
  'steps-week': `/usersummary-service/stats/steps/daily/${week}/${y}`,
  oxygen: `/wellness-service/wellness/daily/spo2acclimation/${y}`,
  vo2max: `/metrics-service/metrics/maxmet/daily/${day(28)}/${y}`,
  'fitness-age': `/fitnessage-service/fitnessage/v2/${y}`,
  'heart-zones': '/biometric-service/heartRateZones/v2',
  weight: `/weight-service/weight/range/${day(28)}/${y}?includeAll=true`,
  activities: '/activitylist-service/activities/search/activities?start=0&limit=10',
  // Body Battery with the lowest and the highest of each half hour: a curve.
  'body-battery-curve': `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${y}&endDate=${y}&chunks=48`,
  day: `/usersummary-service/usersummary/daily?calendarDate=${y}`,
  'hydration-week': `/usersummary-service/stats/hydration/daily/${week}/${y}`,
  food: `/nutrition-service/food/logs/${y}?includeMedia=false`,
  'weight-goal': `/goal-service/goal/user/effective/weightgoal/${day(28)}/${y}`,
  moves: `/wellnessactivity-service/activity/summary/range/${week}/${y}`,
  cycle: `/periodichealth-service/menstrualcycle/summary/${y}`,
  'vo2max-year': `/metrics-service/metrics/maxmet/daily/${day(364)}/${y}`,
  // How far back it answers.
  'days-year': `/usersummary-service/v2/dailysummaries?startDate=${day(364)}&endDate=${day(0)}`,
  'activities-all': '/activitylist-service/activities/search/activities?start=0&limit=99',
};

// The names of the fields, two levels deep; a list says how many it has.
const shape = (v, deep = 2) => {
  if (Array.isArray(v)) return `[${v.length}${v.length && deep ? ` × ${shape(v[0], deep)}` : ''}]`;
  if (v && typeof v === 'object') {
    if (!deep) return '{…}';
    return `{ ${Object.entries(v).map(([k, x]) => (x && typeof x === 'object' ? `${k}: ${shape(x, deep - 1)}` : k)).join(', ')} }`;
  }
  return v === null ? 'null' : typeof v;
};

mkdirSync(OUT, { recursive: true });
for (const [name, path] of Object.entries(ASK)) {
  try {
    const res = await fetch(HOST + path, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    const text = await res.text();
    if (!res.ok || !text) console.log(`${res.ok ? 'empty' : `no (${res.status})`}  ${name}`);
    else {
      const data = JSON.parse(text);
      writeFileSync(join(OUT, `${name}.json`), JSON.stringify(data, null, 1));
      console.log(`yes  ${name}\n     ${shape(data)}`);
    }
  } catch (e) {
    console.log(`no (${e.name})  ${name}`);
  }
  await wait(300);
}
console.log(`\nThe answers are in ${OUT}`);
