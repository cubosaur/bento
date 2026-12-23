// The made-up person of the demo (scripts/demo.mjs): everything of Bento filled in, always around
// the day it is made. Nobody and nothing in here is real: the names, the projects, the meetings
// and the numbers are invented. Keep it that way, also for "just a test".
//
// The same day gives the same data (a random number with a fixed start), so a picture taken twice
// is the same picture.

const MIN = 60_000;
const pad = (n) => String(n).padStart(2, '0');
const at = (iso) => new Date(`${iso}T12:00:00`);
export const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (iso, n) => {
  const d = at(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
/** 0 Monday to 6 Sunday. */
const weekday = (iso) => (at(iso).getDay() + 6) % 7;
const mondayOf = (iso) => addDays(iso, -weekday(iso));
const daysBetween = (a, b) => Math.round((at(b) - at(a)) / (1440 * MIN));

/** Random numbers from 0 to 1 that are the same each time. */
function dice(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- tags ----------

const TAGS = [
  ['work', 'Work', null, 'violet'],
  ['atlas', 'Atlas', 'work'],
  ['atlas-launch', 'Launch', 'atlas'],
  ['atlas-research', 'Research', 'atlas'],
  ['beacon', 'Beacon', 'work'],
  ['team', 'Team', 'work'],
  ['personal', 'Personal', null, 'green'],
  ['health', 'Health', 'personal'],
  ['friends', 'Friends', 'personal'],
  ['reading', 'Reading', 'personal'],
  ['home', 'Home', null, 'blue'],
  ['errands', 'Errands', 'home'],
  ['garden', 'Garden', 'home'],
  ['learning', 'Learning', null, 'yellow'],
  ['spanish', 'Spanish', 'learning'],
  ['piano', 'Piano', 'learning'],
].map(([id, name, parent, color], i) => ({ id: `demo-${id}`, name, parent_id: parent ? `demo-${parent}` : null, color: color ?? null, sort: i + 1 }));
const tag = (id) => (id ? `demo-${id}` : null);

// ---------- tasks ----------

/** This week, day by day: [text, tag, what is under it]. "x" before a text: dropped. */
const THIS_WEEK = [
  [['Send the agenda for the Atlas review', 'atlas'], ['Book a room for the workshop', 'team'], ['Reply to Noa about the icons', 'atlas'], ['Order new running shoes', 'health']],
  [['Write the test plan for Beacon', 'beacon', ['List the devices to test', 'Ask Mika for the last results', 'Share the draft']], ['Read the survey answers', 'atlas-research'], ['x Call the bike shop', 'errands'], ['Chapter 6, exercises 1 to 4', 'spanish']],
  [['Finish the Atlas prototype', 'atlas', ['Empty states', 'Keyboard shortcuts', 'Light look']], ['Prepare the questions for the interviews', 'atlas-research'], ['Pick up the parcel', 'errands'], ['Practise the slow part twice', 'piano']],
  [['Beacon: decide the names of the alerts', 'beacon'], ['Write the launch checklist', 'atlas-launch', ['Texts for the website', 'Pictures in both looks', 'Who answers questions']], ['Buy a present for Robin', 'friends']],
  [['Close the open comments on the prototype', 'atlas'], ['Send the week in five lines', 'team'], ['Plan the offsite dinner', 'team'], ['Tidy the desk', 'home']],
  [['Long run by the river', 'health'], ['Bake bread', 'home', ['Feed the starter', 'Buy rye flour']], ['Repot the basil', 'garden']],
  [['Read two chapters', 'reading'], ['Cook for Monday and Tuesday', 'home'], ['Call grandma', 'friends']],
];
const NEXT_WEEK = [
  [['Rehearse the Atlas demo', 'atlas-launch'], ['Collect the receipts', 'errands']],
  [['Invite people to the Beacon test', 'beacon']],
  [['Pack for the offsite', 'team', ['Charger', 'Notebook', 'Rain jacket']]],
  [],
  [['Write down what we decided at the offsite', 'team']],
  [['Fix the squeaky door', 'home']],
  [],
];
/** The weeks before are drawn from these. */
const POOL = {
  work: [
    ['Review the new onboarding texts', 'atlas'], ['Sketch three ideas for the start page', 'atlas'], ['Compare the two search results', 'atlas-research'], ['Sum up the interviews', 'atlas-research'], ['Answer the questions about the timeline', 'atlas'],
    ['Try Beacon on a slow connection', 'beacon'], ['Write the notes for version 3', 'beacon'], ['Fix the wrong unit in the chart', 'beacon'], ['Ask Theo for the numbers', 'beacon'], ['Update the roadmap', 'team'],
    ['Prepare the retro', 'team'], ['Welcome Ines to the team', 'team'], ['Clean up the shared folder', 'team'], ['Draft the budget for spring', 'work'], ['Order a second monitor', 'work'], ['Check the colours for contrast', 'atlas'],
    ['Record a short demo', 'atlas-launch'], ['Choose the pictures for the website', 'atlas-launch'], ['Collect old screenshots', 'atlas-launch'], ['Merge the two address lists', 'beacon'],
  ],
  life: [
    ['Buy groceries', 'errands'], ['Return the library books', 'errands'], ['Descale the kettle', 'home'], ['Change the bed sheets', 'home'], ['Plant the spring bulbs', 'garden'], ['Trim the hedge', 'garden'], ['Learn twenty new words', 'spanish'],
    ['Listen to a podcast in Spanish', 'spanish'], ['Learn the left hand by heart', 'piano'], ['Write to Kim', 'friends'], ['Find a film for Friday', 'friends'], ['Swim 1 km', 'health'], ['Stretch after the run', 'health'], ['Finish the novel', 'reading'],
    ['Pay the electricity bill', 'home'], ['Print the photos', 'home'], ['Sew the button back on', 'home'], ['Look for a lamp', 'errands'],
  ],
};
/** Tasks that repeat: the rule, and since how many weeks. */
const SERIES = [
  { id: 'demo-plan', text: 'Plan the week', tag: 'work', unit: 'week', every: 1, weekdays: [0], sort: -3 },
  { id: 'demo-plants', text: 'Water the plants', tag: 'garden', unit: 'week', every: 1, weekdays: [0, 3], sort: 60 },
  { id: 'demo-vocab', text: 'Ten minutes of vocabulary', tag: 'spanish', unit: 'day', every: 1, weekdays: [], sort: 61 },
  { id: 'demo-rent', text: 'Pay the rent', tag: 'home', unit: 'month', every: 1, weekdays: [], sort: -2 },
];
const WEEKS_BACK = 12;

function tasks(today, roll) {
  const items = [];
  const thisMonday = mondayOf(today);
  const first = addDays(thisMonday, -7 * WEEKS_BACK);
  let n = 0;
  const put = (day, text, tagId, state, sort, more = {}) => {
    const id = more.id ?? `demo-task-${++n}`;
    items.push({ id, day, text, state, parent_id: null, sort, tag_id: tag(tagId), series_id: null, ...more, id });
    return id;
  };
  const written = (monday, week) => {
    week.forEach((list, d) => {
      const day = addDays(monday, d);
      list.forEach(([raw, tagId, under], i) => {
        const text = raw.replace(/^x /, '');
        const past = day < today;
        // Today is half done; of the days before, one thing is still open.
        const done = past ? !(d === 3 && i === 1) : day === today && i === 0;
        const state = raw !== text && past ? 'dropped' : done && !under ? 'done' : under && past ? 'done' : 'open';
        const id = put(day, text, tagId, state, i + 1);
        (under ?? []).forEach((t, k) => put(day, t, tagId, past || (day === today && k === 0) ? 'done' : 'open', k + 1, { parent_id: id }));
      });
    });
  };
  for (let w = -WEEKS_BACK; w < 0; w++) {
    const monday = addDays(thisMonday, w * 7);
    const work = [...POOL.work].sort(() => roll() - 0.5);
    const life = [...POOL.life].sort(() => roll() - 0.5);
    for (let d = 0; d < 7; d++) {
      const list = d < 5 ? [...work.splice(0, 2 + Math.floor(roll() * 2)), ...life.splice(0, 1)] : life.splice(0, 2 + Math.floor(roll() * 2));
      list.forEach(([text, tagId], i) => put(addDays(monday, d), text, tagId, roll() < 0.9 ? 'done' : roll() < 0.6 ? 'dropped' : 'open', i + 1));
    }
  }
  written(thisMonday, THIS_WEEK);
  written(addDays(thisMonday, 7), NEXT_WEEK);

  const series = SERIES.map((s) => {
    const start = s.unit === 'month' ? `${addDays(first, 31).slice(0, 7)}-01` : addDays(first, s.weekdays[0] ?? 0);
    const on = (day) => (s.unit === 'day' ? true : s.unit === 'week' ? s.weekdays.includes(weekday(day)) : day.slice(8) === '01');
    // The tasks up to today, with their ticks; the ones to come are made by Bento itself.
    for (let day = start; day <= today; day = addDays(day, 1)) {
      if (!on(day)) continue;
      const done = day < today ? roll() < 0.86 : false;
      put(day, s.text, s.tag, done ? 'done' : 'open', s.sort, { id: day === start ? `${s.id}-first` : `${s.id}-${day}`, series_id: s.id });
    }
    return { id: s.id, text: s.text, tag_id: tag(s.tag), sort: s.sort, first_day: start, anchor: start, unit: s.unit, every: s.every, weekdays: s.weekdays.join(','), until: null };
  });
  return { items, series };
}

// ---------- the calendar ----------

const h = (text) => {
  const [a, b] = text.split(':').map(Number);
  return a * 60 + b;
};
function events(today) {
  const thisMonday = mondayOf(today);
  const first = addDays(thisMonday, -7 * WEEKS_BACK);
  const out = [];
  const put = (id, day, from, to, title, tagId, role, more = {}) =>
    out.push({ id: `demo-ev-${id}`, day, start_min: from ? h(from) : null, end_min: to ? h(to) : null, title, location: '', tag_id: tag(tagId), repeat: 'none', until: null, role, end_day: null, origin: null, skip: null, ...more });
  const on = (d, week = 0) => addDays(thisMonday, week * 7 + d);

  put('standup', first, '09:30', '09:45', 'Stand-up', 'team', 'active', { repeat: 'weekdays', origin: 'teams' });
  put('atlas', addDays(first, 1), '11:00', '12:00', 'Atlas review', 'atlas', 'host', { repeat: 'weekly', location: 'https://meet.example.com/atlas', skip: JSON.stringify([on(1, -3)]) });
  put('noa', addDays(first, 2), '15:30', '16:00', 'One to one with Noa', 'team', 'host', { repeat: 'weekly' });
  put('beacon', addDays(first, 3), '14:00', '14:45', 'Beacon sync', 'beacon', 'active', { repeat: 'weekly', origin: 'teams' });
  put('lunch', addDays(first, 4), '12:30', '13:15', 'Lunch and learn', 'work', 'ignore', { repeat: 'weekly', origin: 'teams' });
  put('gym', first, '18:30', '19:30', 'Gym', 'health', 'none', { repeat: 'weekly' });
  put('piano', addDays(first, 3), '18:00', '18:45', 'Piano lesson', 'piano', 'active', { repeat: 'weekly', location: 'Music school, room 4' });
  put('spanish', addDays(first, 1), '19:00', '20:30', 'Spanish class', 'spanish', 'active', { repeat: 'weekly' });
  put('birthday', addDays(on(4), -365 + 0), null, null, "Robin's birthday", 'friends', 'none', { repeat: 'yearly' });
  // This week.
  put('mika', on(0), null, null, 'Mika on holiday', 'team', 'ignore', { end_day: on(3) });
  put('company', on(0), '14:00', '15:00', 'Company update', 'work', 'passive', { origin: 'teams' });
  put('critique', on(1), '11:30', '12:30', 'Design critique', 'atlas', 'passive', { origin: 'teams' });
  put('workshop', on(2), '10:00', '12:00', 'Workshop: the first five minutes', 'atlas-research', 'host', { location: 'Room Birch' });
  put('interview1', on(2), '13:30', '14:15', 'Interview: how people plan', 'atlas-research', 'active', { origin: 'teams' });
  put('interview2', on(3), '10:15', '11:00', 'Interview: how people plan', 'atlas-research', 'active', { origin: 'teams' });
  put('budget', on(3), '11:00', '11:30', 'Budget for spring', 'work', 'passive', { origin: 'teams' });
  put('retro', on(4), '15:00', '16:00', 'Retro', 'team', 'host');
  put('focus', on(4), '09:45', '11:45', 'Focus time', 'work', 'none');
  put('dinner', on(4), '19:30', '22:00', 'Dinner with Robin and Kim', 'friends', 'active', { location: 'The Green Door' });
  put('market', on(5), '10:00', '11:00', "Farmers' market", 'errands', 'none');
  put('walk', on(6), '11:00', '13:00', 'Walk around the lake', 'friends', 'active');
  // Next week, and some of the weeks before.
  put('offsite', on(2, 1), null, null, 'Team offsite', 'team', 'active', { end_day: on(4, 1) });
  put('demo', on(1, 1), '16:00', '16:45', 'Atlas demo for everyone', 'atlas-launch', 'host', { location: 'https://meet.example.com/demo' });
  put('checkup', on(0, 1), '08:30', '09:00', 'Check-up', 'health', 'none');
  put('trip', on(4, -5), null, null, 'Trip to the lake', 'friends', 'none', { end_day: on(6, -5) });
  put('kickoff', on(0, -9), '10:00', '11:30', 'Beacon 3 kick-off', 'beacon', 'active', { origin: 'teams' });
  put('concert', on(5, -3), '20:00', '22:30', 'Concert in the old hall', 'friends', 'none');
  put('talk', on(2, -2), '17:00', '18:00', 'Talk: maps and memory', 'learning', 'passive');
  put('fair', on(6, -7), '10:00', '14:00', 'Book fair', 'reading', 'none');
  return out;
}

// ---------- meeting notes and achievements ----------

const MEETINGS = {
  atlas: [
    ['The prototype opens in under a second on every test device.', 'Noa redraws the three icons that were hard to read.', 'Keep the search field at the top, people looked for it there.', 'Next week: the empty states.'],
    ['Seven of nine people found the calendar without help.', 'The word "canvas" confused two of them.', 'Theo tries a shorter first page.', 'No new features before the launch.'],
    ['We launch in the second week, not the first.', 'The checklist has an owner for each line.', 'Pictures in the dark and the light look.'],
    ['Two ways to show overlapping meetings, we keep the columns.', 'Ines writes the texts for the website.', 'Ask the people from the first round again.'],
    ['The start is quicker, the first drawing of the week is not.', 'Mika measures it on an old laptop.', 'The colours pass the contrast check.'],
  ],
  noa: [
    ['Wants to lead the workshop on her own next time.', 'Would like more time for drawing, less for meetings.', 'I ask for a day without meetings, starting next month.'],
    ['The icons are done, happy with the round ones.', 'Holiday in spring, two weeks.', 'Send her the book about maps.'],
    ['First month as mentor for Ines goes well.', 'We try a shared list instead of messages.'],
  ],
  beacon: [
    ['Alerts have three levels, not five.', 'Theo sends the numbers on Friday.', 'The old address list goes away at the end of the month.'],
    ['Slow connections: the page now waits instead of failing.', 'We test with twelve people, not with five.', 'Names for the alerts by next week.'],
    ['Version 3 is ready for the first testers.', 'Known: the chart shows the wrong unit in one place.', 'Mika writes the notes for the release.'],
  ],
};
const ACHIEVEMENTS = [
  [9, 'atlas', 'Atlas prototype tested with nine people, and seven found everything alone'],
  [24, 'health', 'Ran 10 km without a break'],
  [41, 'team', 'First workshop with the whole team, and it ended on time'],
  [66, 'spanish', 'Ordered a whole dinner in Spanish'],
  [95, 'beacon', 'Beacon 2 out, one day early'],
  [128, 'piano', 'Played a piece by heart in front of friends'],
  [160, 'garden', 'First tomatoes from the balcony'],
  [201, 'reading', 'Twelve books by summer'],
  [240, 'atlas', 'Atlas got a yes for the next year'],
  [288, 'health', 'A month of walks, every single day'],
  [330, 'home', 'Built the shelf in the hallway'],
  [372, 'team', 'Hired Ines'],
];
function notes(today) {
  const thisMonday = mondayOf(today);
  const out = [];
  const meet = { atlas: ['Atlas review', 1, '11:00', 'atlas'], noa: ['One to one with Noa', 2, '15:30', 'team'], beacon: ['Beacon sync', 3, '14:00', 'beacon'] };
  for (let w = 0; w >= -8; w--) {
    for (const [key, [title, d, time, tagId]] of Object.entries(meet)) {
      const day = addDays(thisMonday, w * 7 + d);
      if (day > today || (key === 'atlas' && w === -3) || (key === 'noa' && w % 2)) continue;
      const texts = MEETINGS[key];
      out.push({ id: `demo-note-${key}-${-w}`, kind: 'meeting', day, title, body: texts[-w % texts.length].join('\n'), tag_id: tag(tagId), event_id: `demo-ev-${key}`, start_min: h(time) });
    }
  }
  out.push({ id: 'demo-note-kickoff', kind: 'meeting', day: addDays(thisMonday, -63), title: 'Beacon 3 kick-off', body: 'Three goals: faster, calmer, easier to read.\nEach goal has one number we look at every month.\nTheo and Mika build, I test.', tag_id: tag('beacon'), event_id: 'demo-ev-kickoff', start_min: h('10:00') });
  ACHIEVEMENTS.forEach(([ago, tagId, title], i) => out.push({ id: `demo-win-${i}`, kind: 'achievement', day: addDays(today, -ago), title: '', body: title, tag_id: tag(tagId), event_id: null, start_min: null }));
  return out;
}

// ---------- the weekly notes ----------

const div = (s) => `<div>${s}</div>`;
const li = (...s) => `<ul>${s.map((x) => `<li>${x}</li>`).join('')}</ul>`;
const WEEKS = [
  [
    ['Atlas', 'blue', div('Launch in the <b>second week</b>. What is still missing:') + li('Texts for the website', 'Pictures<ul><li>dark look</li><li>light look</li></ul>', '<s>Icons</s>') + div('<mark class="hl-y">Demo for everyone next Tuesday</mark>')],
    ['Beacon', 'orange', li('Three levels of alerts, not five', 'Names: calm words, no capitals', '<i>Ask Theo for the numbers</i>')],
    ['Ideas', 'yellow', li('A map of all our notes', 'One page that explains the project to a new person', 'Shorter meetings on Fridays')],
    ['Present for Robin', 'pink', li('The cookbook', 'Tickets for the old hall', 'A plant that is hard to kill')],
    ['', null, div('Bus 14 does not run this week.')],
  ],
  [
    ['Atlas', 'blue', li('Seven of nine found the calendar', 'Two asked what a canvas is', '<b>Keep</b> the search at the top')],
    ['Workshop', 'green', div('Plan for two hours:') + li('10 min: everyone draws their week', '40 min: in pairs', 'Break', '30 min: pick one idea')],
    ['Books', 'purple', li('The one about maps', 'Short stories for the train')],
  ],
  [
    ['Beacon', 'orange', li('Slow connections: wait, do not fail', 'Twelve testers')],
    ['Garden', 'green', li('Bulbs in the front', 'Basil inside before the frost')],
  ],
  [
    ['Lake trip', 'teal', li('Train at 8:10', 'Boots, thermos, cards', 'Kim brings the map')],
    ['Team', 'grey', li('Ines starts on Monday', 'Desk by the window', 'Lunch on the first day')],
  ],
];
function weekPages(today) {
  const thisMonday = mondayOf(today);
  return Array.from({ length: 9 }, (_, w) => ({
    week: addDays(thisMonday, -7 * w),
    body: JSON.stringify({ v: 3, cards: WEEKS[w % WEEKS.length].map(([title, tint, html], i) => ({ id: `demo-card-${w}-${i}`, title, tint, blocks: [{ id: `demo-block-${w}-${i}`, type: 'text', html }] })) }),
  }));
}

// ---------- the journal ----------

const DIARY = [
  'A slow morning with the window open. The prototype finally does what I had in my head three weeks ago.\n\nWalked home the long way.',
  'Too many meetings, but the one with Noa was good. She is ready for more.\n\nPiano: the slow part is no longer slow.',
  'Rain all day. Soup, blanket, two chapters. No complaints.',
  'Ran along the river before breakfast. Cold hands, clear head.\n\nI want to remember how quiet the city was.',
  'The workshop went better than the plan. The best idea came from Ines, on her fourth day.',
  'Tired. Nothing wrong, just tired. Early night.',
  'Bread number six is the first one that looks like bread.',
  'Kim called out of nowhere and we talked for an hour. We should do this more often than twice a year.',
  'Understood a whole conversation on the train, in Spanish. They were talking about a cat.',
  'Finished the novel. Sat there for a while afterwards.',
  'Said no to something today and it felt fine.',
  'The market had the first mandarins. Winter can come.',
  'Everything took longer than it should, and at the end it was still a good day.',
  'Fixed the lamp myself. It took one screw and four videos.',
];
function journal(today, roll) {
  const out = [];
  for (let ago = 0, n = 0; ago < 45; ago++) if (ago < 2 || roll() < 0.62) out.push({ day: addDays(today, -ago), body: DIARY[n++ % DIARY.length] });
  return out;
}

// ---------- Health ----------

function cycle(today, roll) {
  const days = new Map();
  const mark = (day, what) => day <= today && days.set(day, { period: 0, migraine: 0, ...days.get(day), [what]: 1 });
  // The last period began 19 days ago, so the next one is near and shows as likely.
  let start = addDays(today, -19);
  for (let i = 0; i < 10; i++) {
    const long = 4 + Math.floor(roll() * 2);
    for (let d = 0; d < long; d++) mark(addDays(start, d), 'period');
    if (roll() < 0.7) mark(addDays(start, -1), 'migraine');
    if (roll() < 0.5) mark(addDays(start, 11 + Math.floor(roll() * 5)), 'migraine');
    start = addDays(start, -(27 + Math.floor(roll() * 4)));
  }
  mark(addDays(today, -6), 'migraine');
  // One day with both.
  mark(addDays(today, -19), 'migraine');
  return [...days].map(([day, v]) => ({ day, ...v }));
}

// ---------- Consistency ----------

const ROUTINES = [
  ['stretch', 'Stretch', 'day', 1, 0.9],
  ['read', 'Read 20 minutes', 'day', 1, 0.82],
  ['phone', 'No phone in bed', 'day', 1, 0.74],
  ['strength', 'Strength training', 'week', 2, 0.3],
  ['family', 'Call family', 'week', 1, 0.16],
  ['recipe', 'Try a new recipe', 'month', 2, 0.07],
  ['photos', 'Back up the photos', 'month', 1, 0.035],
];
function consistency(today, roll) {
  const first = addDays(today, -150);
  const marks = [];
  for (let day = first; day <= today; day = addDays(day, 1)) {
    const way = daysBetween(first, day) / 150;
    for (const [id, , cadence, , odds] of ROUTINES) {
      if (day === today && id !== 'stretch' && id !== 'read') continue;
      // It gets better over the months; the last days are all done, so there is a streak.
      const near = daysBetween(day, today) <= 12 && cadence === 'day';
      if (near || roll() < odds * (cadence === 'day' ? 0.72 + 0.3 * way : 1)) marks.push({ routine_id: `demo-rt-${id}`, day, state: 1 });
      else if (cadence === 'day' && roll() < 0.12) marks.push({ routine_id: `demo-rt-${id}`, day, state: 2 });
    }
  }
  // Every week and every month gets what it needs, so their streaks show too.
  const need = (id, from, to, times) => {
    const has = marks.filter((m) => m.routine_id === `demo-rt-${id}` && m.day >= from && m.day <= to).length;
    for (let k = has, d = 1; k < times; d += 2) {
      const day = addDays(from, d);
      if (day > today || day > to) break;
      if (marks.some((m) => m.routine_id === `demo-rt-${id}` && m.day === day)) continue;
      marks.push({ routine_id: `demo-rt-${id}`, day, state: 1 });
      k++;
    }
  };
  for (let w = 1; w <= 7; w++) {
    const monday = addDays(mondayOf(today), -7 * w);
    need('strength', monday, addDays(monday, 6), 2);
    need('family', monday, addDays(monday, 6), 1);
  }
  for (let m = 1, d = `${today.slice(0, 7)}-01`; m <= 3; m++) {
    const last = addDays(d, -1);
    d = `${last.slice(0, 7)}-01`;
    need('recipe', d, last, 2);
    need('photos', d, last, 1);
  }
  return { routines: ROUTINES.map(([id, name, cadence, times], i) => ({ id: `demo-rt-${id}`, name, cadence, times, sort: i + 1, first_day: first })), marks };
}

// ---------- Fitness ----------

const FIT_DAYS = 400;
const CURVES = 28;
function fitness(today, nowMin, roll) {
  const days = [];
  const activities = [];
  const first = addDays(today, -FIT_DAYS);
  const wave = (i, len, off = 0) => Math.sin(((i + off) / len) * 2 * Math.PI);
  const near = (v, by) => v + (roll() - 0.5) * 2 * by;
  const week = [];
  for (let i = 0; i <= FIT_DAYS; i++) {
    const day = addDays(first, i);
    const wd = weekday(day);
    const isToday = day === today;
    const fit = i / FIT_DAYS;
    const put = (part, body) => days.push({ day, part, body: JSON.stringify(body) });

    // The night.
    const bed = Math.round(near(wd >= 5 ? -20 : -50, 35));
    const total = Math.round(near(wd >= 5 ? 470 : 432, 45));
    const awake = Math.round(near(22, 12));
    const deep = Math.round(total * near(0.19, 0.04));
    const rem = Math.round(total * near(0.22, 0.04));
    const score = Math.max(48, Math.min(96, Math.round(near(74 + (total - 430) / 8, 8))));
    const wake = bed + total + awake;
    const rhr = Math.round(near(58 - 5 * fit + 1.5 * wave(i, 60), 1.6));
    put('sleep', { from: bed, to: wake, total, deep, light: total - deep - rem, rem, awake, wakes: Math.round(near(2, 2)), score, grade: score >= 90 ? 'EXCELLENT' : score >= 80 ? 'GOOD' : score >= 60 ? 'FAIR' : 'POOR', need: 480, stress: Math.round(near(17, 5)), hr: rhr + 3, breath: Math.round(near(14, 1)), breathLow: 11, breathHigh: 18, nextNeed: 480, bedFrom: 1350, bedTo: 1410 });
    const hrv = Math.round(near(52 + 9 * fit + 3 * wave(i, 45, 10), 5));
    week.push(hrv);
    if (week.length > 7) week.shift();
    const avg7 = Math.round(week.reduce((a, b) => a + b, 0) / week.length);
    const low = Math.round(48 + 8 * fit);
    const up = low + 16;
    put('hrv', { avg: hrv, week: avg7, high: hrv + Math.round(near(22, 6)), low, up, status: avg7 >= low && avg7 <= up ? 'BALANCED' : 'UNBALANCED' });

    // What was done: runs on Tuesday, Thursday and Saturday, weights on Monday, sometimes a ride, a swim or a walk.
    const did = [];
    const act = (kind, name, from, len, more) => {
      const id = `9${String(i).padStart(4, '0')}${did.length}`;
      if (isToday && from + len > nowMin) return;
      const hr = more.hr ?? 130;
      const secs = len * 60;
      const hard = Math.min(0.6, Math.max(0.05, (hr - 120) / 60));
      const zones = [0.12, 0.88 - hard - 0.12, hard * 0.6, hard * 0.33, hard * 0.07].map((p) => Math.round(secs * p));
      did.push({ id, day, name, kind, at: from, len, moving: len, kcal: Math.round(len * (hr / 14)), hrMax: hr + Math.round(near(20, 5)), load: Math.round(len * (hr / 90)), aerobic: Math.round(near(2.2 + hard * 3, 0.3) * 10) / 10, anaerobic: Math.round(hard * 25) / 10, effect: hard > 0.45 ? 'TEMPO' : hard > 0.25 ? 'AEROBIC_BASE' : 'RECOVERY', zones, bb: -Math.round(len / 4), moderate: Math.round(len * (1 - hard)), vigorous: Math.round(len * hard), ...more });
    };
    const run = (name, from, kmLong) => {
      const pace = near(6.25 - 0.8 * fit, 0.2); // minutes for a kilometre
      const len = Math.round(kmLong * pace * 10) / 10;
      act('running', name, from, len, { far: Math.round(kmLong * 1000), hr: Math.round(near(150 - 4 * fit, 5)), speed: Math.round((1000 / (pace * 60)) * 1000) / 1000, cadence: Math.round(near(168, 4)), climb: Math.round(near(40, 25)), steps: Math.round(len * 168), vo2: Math.round(43 + 5 * fit), power: Math.round(near(255, 15)), best: i === FIT_DAYS - 24 });
    };
    if (wd === 1 && roll() < 0.85) run('Easy run', h('07:10'), near(5.5 + 2 * fit, 0.8));
    if (wd === 3 && roll() < 0.8) run('Intervals', h('07:05'), near(6 + 2 * fit, 0.6));
    if (wd === 5 && roll() < 0.88) run(i === FIT_DAYS - 24 ? 'First 10 km' : 'Long run by the river', h('09:20'), near(8 + 6 * fit, 1.2));
    if (wd === 0 && roll() < 0.85) act('strength_training', 'Gym', h('18:35'), Math.round(near(50, 6)), { hr: Math.round(near(112, 6)), sets: 15, reps: 148, exercises: [{ name: 'SQUAT', sets: 4, reps: 32, kg: Math.round(40 + 25 * fit) }, { name: 'BENCH_PRESS', sets: 4, reps: 36, kg: Math.round(25 + 12 * fit) }, { name: 'ROW', sets: 4, reps: 40, kg: Math.round(30 + 12 * fit) }, { name: 'PLANK', sets: 3, reps: 3 }] });
    if (wd === 6 && roll() < 0.5) act('walking', 'Walk around the lake', h('11:15'), Math.round(near(85, 15)), { hr: 98, far: Math.round(near(6800, 900)), steps: 8900, speed: 1.33 });
    if (wd === 2 && roll() < 0.35) act('cycling', 'Ride after work', h('18:10'), Math.round(near(55, 10)), { hr: Math.round(near(128, 6)), far: Math.round(near(19000, 3000)), speed: 5.8, climb: Math.round(near(140, 60)) });
    if (wd === 4 && roll() < 0.3) act('lap_swimming', 'Swim', h('07:15'), 40, { hr: 124, far: 1500, speed: 0.62 });
    did.forEach((a) => activities.push({ id: a.id, day, body: JSON.stringify(a) }));

    // The day in numbers.
    const part = isToday ? Math.max(0.05, Math.min(1, (nowMin - 420) / 900)) : 1;
    const runSteps = did.reduce((s, a) => s + (a.steps ?? 0), 0);
    const steps = Math.round(near(6900 + 1200 * (wd >= 5), 1900) * part + runSteps);
    const stress = Math.round(near(31 + (wd < 5 ? 5 : -4), 6));
    const high = Math.max(45, Math.min(100, Math.round(near(62 + score / 3.4, 6))));
    const lowest = Math.max(5, Math.round(high - near(58, 9) * (isToday ? part : 1)));
    const moderate = did.reduce((s, a) => s + (a.moderate ?? 0), 0) + Math.round(near(6, 5) * part);
    const vigorous = did.reduce((s, a) => s + (a.vigorous ?? 0), 0);
    const active = Math.round(near(310, 70) * part + did.reduce((s, a) => s + a.kcal, 0));
    const until = isToday ? nowMin : 1440;
    const awakeMin = Math.max(30, until - wake);
    put('sum', { steps, goal: 8000, far: Math.round(steps * 0.74), floors: Math.round(near(9, 5) * part), floorsDown: Math.round(near(9, 5) * part), floorsGoal: 10, kcal: Math.round(1480 * (until / 1440) + active), active, resting: Math.round(1480 * (until / 1440)), hrLow: rhr - 3, hrHigh: did.length ? Math.max(...did.map((a) => a.hrMax)) : Math.round(near(112, 8)), rhr, moderate, vigorous, minutesGoal: 150, stress, stressMax: Math.round(near(88, 8)), rest: Math.round(awakeMin * 0.34 + 300), low: Math.round(awakeMin * 0.3), medium: Math.round(awakeMin * 0.2), high: Math.round(awakeMin * 0.05), moved: Math.round(awakeMin * 0.11), bbLow: lowest, bbHigh: high, bbIn: Math.round(near(58, 8)), bbOut: high - lowest, bbNow: lowest + (isToday ? 0 : 2), breath: Math.round(near(15, 1)), breathLow: 11, breathHigh: 21, oxygen: Math.round(near(96, 1)), oxygenLow: Math.round(near(91, 2)), water: Math.round((near(1900, 500) * part) / 50) * 50, waterGoal: 2200, until, events: [{ kind: 'SLEEP', at: bed, len: total + awake, bb: Math.round(near(56, 8)) }, ...did.map((a) => ({ kind: 'ACTIVITY', at: a.at, len: Math.round(a.len), bb: a.bb }))] });
    put('moving', { sitting: Math.round(awakeMin * 0.68), active: Math.round(awakeMin * 0.24), very: Math.round(awakeMin * 0.08), wake: high });
    if (i % 7 === 5) put('vo2', { run: Math.round((43 + 5 * fit + near(0, 0.3)) * 10) / 10 });
    if (i % 7 === 0) put('weight', { kg: Math.round((71.5 - 2.4 * fit + near(0, 0.4)) * 10) / 10, bmi: 23 });
    if (i % 5 === 0) put('age', { age: Math.round((33 - 4 * fit) * 10) / 10, real: 34, best: 27.5 });
    if (!isToday || part > 0.4) put('food', { kcal: Math.round(near(2150, 250) * part), goal: 2200, protein: Math.round(near(95, 15) * part), carbs: Math.round(near(250, 30) * part), fat: Math.round(near(75, 12) * part) });

    // The curves of the last weeks.
    if (i <= FIT_DAYS - CURVES) continue;
    const heart = [];
    const batt = [];
    const oxygen = [];
    let drift = 0;
    for (let m = 0; m <= until; m += 4) {
      const asleep = m < wake;
      const busy = did.find((a) => m >= a.at && m <= a.at + a.len);
      drift = drift * 0.92 + (roll() - 0.5) * 7;
      const base = asleep ? rhr + 2 + 4 * Math.sin(m / 45) : rhr + 19 + 6 * Math.sin(m / 95);
      heart.push([m, Math.round(busy ? busy.hr + drift * 1.4 - 18 * Math.max(0, 1 - (m - busy.at) / 7) : base + drift)]);
    }
    const morning = Math.max(20, high - Math.round(near(52, 5)));
    for (let m = 0; m <= until; m += 15) {
      const up7 = Math.min(1, m / Math.max(1, wake));
      const down = Math.max(0, (m - wake) / (1440 - wake));
      batt.push([m, Math.round(m <= wake ? morning + (high - morning) * up7 : high - (high - lowest) * Math.pow(down, 0.85))]);
    }
    for (let m = Math.max(0, bed); m < wake; m += 60) oxygen.push([m, Math.round(near(95.5, 1.6))]);
    const night = [];
    for (let m = bed + 10; m < wake; m += 5) night.push([m, Math.round(hrv + 9 * Math.sin((m - bed) / 55) + (roll() - 0.5) * 14)]);
    put('c.heart', heart);
    put('c.batt', batt);
    put('c.hrv', night);
    put('c.oxygen', oxygen);
  }
  // Connected, and read just now. (The number is no key, and `at` lies ahead so that Bento does not ask Garmin.)
  const meta = { key: 'demo-no-key', token: null, tokenEnds: 0, at: Date.now() + 364 * 1440 * MIN, error: null, keyBad: false, first, back: first, zones: [96, 115, 134, 153, 172, 191], inExport: false };
  return { days, activities, meta };
}

// ---------- Canvas ----------

/** The pictures of the canvases: made by scripts/demo.mjs, no photos. */
export const PICTURES = { lake: 'demo-pic-lake', dusk: 'demo-pic-dusk', forest: 'demo-pic-forest', night: 'demo-pic-night' };
export const PICTURE_SIZE = { w: 1200, h: 800 };

function canvases(today, keysFor) {
  const groups = [{ id: 'demo-group-work', name: 'Projects', sort: 1 }, { id: 'demo-group-home', name: 'Home and away', sort: 2 }];
  const boards = [];
  const board = (id, name, group, tagId, ago, make) => {
    const els = [];
    let n = 0;
    const add = (type, x, y, w, hh, more) => {
      const el = { id: `demo-${id}-${++n}`, type, x, y, w, h: hh, ...more };
      els.push(el);
      return el;
    };
    const kit = {
      frame: (x, y, w, hh, title, color) => add('frame', x, y, w, hh, { name: title, color, base: { x, y, w, h: hh } }),
      text: (x, y, w, text, size = 22, more = {}) => add('text', x, y, w, Math.round(size * 1.3 * (text.split('\n').length)), { text, size, color: 'white', autoW: false, ...more }),
      note: (x, y, text, color = 'yellow', more = {}) => add('sticky', x, y, 180, 180, { text, color, size: 15, font: 'shantell', ...more }),
      shape: (x, y, w, hh, text, color = 'blue', more = {}) => add('shape', x, y, w, hh, { kind: 'rect', color, fill: 'tint', stroke: 3, text, ...more }),
      pen: (x, y, points, color = 'white', stroke = 4) => {
        const xs = points.filter((_, i) => i % 2 === 0);
        const ys = points.filter((_, i) => i % 2);
        return add('pen', x, y, Math.max(...xs), Math.max(...ys), { points, color, stroke });
      },
      image: (x, y, w, asset, more = {}) => add('image', x, y, w, Math.round((w * PICTURE_SIZE.h) / PICTURE_SIZE.w), { asset, nw: PICTURE_SIZE.w, nh: PICTURE_SIZE.h, ...more }),
      link: (x, y, url, title) => add('link', x, y, 240, 52, { url, title }),
      arrow: (from, to, u1 = 1, v1 = 0.5, u2 = 0, v2 = 0.5, color = 'grey') => {
        const a = { x: from.x + from.w * u1, y: from.y + from.h * v1, bind: from.id, u: u1, v: v1 };
        const b = { x: to.x + to.w * u2, y: to.y + to.h * v2, bind: to.id, u: u2, v: v2 };
        return add('arrow', Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y), { a, b, color, stroke: 3, head: 'end' });
      },
      into: (frame, ...list) => list.forEach((el) => (el.frame = frame.id)),
    };
    make(kit);
    // Frames lie at the back.
    els.sort((a, b) => (b.type === 'frame') - (a.type === 'frame'));
    const keys = keysFor(els.length);
    els.forEach((el, i) => (el.z = keys[i]));
    boards.push({ id: `demo-canvas-${id}`, name, group_id: group, tag_id: tag(tagId), day: addDays(today, -ago), els });
  };

  board('launch', 'Atlas launch', groups[0].id, 'atlas-launch', 0, (k) => {
    k.text(0, -150, 700, 'Atlas launch', 56, { bold: true, font: 'bricolage' });
    k.text(0, -72, 800, 'Three weeks, one page. What is not here does not happen.', 20, { color: 'grey' });
    const before = k.frame(0, 20, 480, 520, 'Before', 'blue');
    const during = k.frame(560, 20, 480, 520, 'Launch week', 'green');
    const after = k.frame(1120, 20, 480, 520, 'After', 'orange');
    const a = k.note(30, 60, 'Texts for the website\n\nInes');
    const b = k.note(260, 60, 'Pictures, dark and light', 'blue');
    const c = k.note(30, 290, 'Try it on an old laptop\n\nMika', 'grey');
    const d = k.note(260, 290, 'Demo for everyone\nTuesday, 16:00', 'pink');
    k.into(before, a, b, c, d);
    const e = k.shape(600, 80, 400, 90, 'Open the doors', 'green');
    const f = k.shape(600, 230, 400, 90, 'Answer every question the same day', 'green');
    const g = k.shape(600, 380, 400, 90, 'Fix the three loudest things', 'green');
    k.into(during, e, f, g);
    const i = k.note(1150, 60, 'Ask nine people again', 'orange');
    const j = k.note(1380, 60, 'Thank-you lunch', 'yellow');
    const l = k.link(1150, 290, 'https://example.com/atlas/checklist', 'The launch checklist');
    const m = k.text(1150, 370, 420, 'What went well?\nWhat do we do differently next time?', 22);
    k.into(after, i, j, l, m);
    k.arrow(b, e);
    k.arrow(e, f, 0.5, 1, 0.5, 0);
    k.arrow(f, g, 0.5, 1, 0.5, 0);
    k.arrow(g, i, 1, 0.5, 0, 0.6);
  });

  board('journey', 'The first five minutes', groups[0].id, 'atlas-research', 3, (k) => {
    k.text(0, -90, 700, 'The first five minutes', 44, { bold: true, font: 'bricolage' });
    const steps = [['Opens it', 'blue'], ['Looks around', 'blue'], ['Writes a first task', 'green'], ['Gets stuck', 'red'], ['Finds the calendar', 'green']];
    const boxes = steps.map(([t, color], i) => k.shape(i * 270, 0, 200, 110, t, color, { kind: i === 3 ? 'ellipse' : 'rect' }));
    boxes.slice(1).forEach((x, i) => k.arrow(boxes[i], x));
    k.note(0, 170, '"Is this mine already?"', 'grey');
    k.note(270, 170, 'Everyone clicks the calendar first', 'yellow');
    k.note(540, 170, 'No one read the welcome text', 'yellow');
    const why = k.note(810, 170, '"What is a canvas?"\n\n2 of 9', 'pink');
    k.note(1080, 170, '7 of 9, without help', 'green');
    k.arrow(boxes[3], why, 0.5, 1, 0.5, 0, 'red');
    k.text(810, 380, 420, 'Idea: say it with a picture, not with a word', 22, { color: 'yellow', font: 'shantell' });
  });

  board('lake', 'Weekend at the lake', groups[1].id, 'friends', 6, (k) => {
    k.text(0, -100, 700, 'Weekend at the lake', 48, { bold: true, font: 'bricolage' });
    k.image(0, 0, 640, PICTURES.lake);
    k.image(670, 0, 400, PICTURES.dusk);
    k.image(670, 290, 400, PICTURES.forest, { r: -3 });
    k.note(0, 460, 'Train at 8:10\nBack on Sunday, 18:40', 'blue');
    k.note(210, 460, 'Kim: map\nRobin: cards\nMe: thermos, bread', 'yellow');
    k.link(430, 460, 'https://example.com/lake/huts', 'Huts by the lake');
    k.link(430, 530, 'https://example.com/lake/paths', 'The path around it, 11 km');
    k.pen(430, 610, [0, 40, 30, 10, 70, 0, 120, 14, 160, 50, 150, 90, 100, 110, 50, 100, 10, 76, 0, 40], 'blue', 6);
    k.text(600, 640, 260, 'counterclockwise!', 22, { font: 'shantell', color: 'blue' });
  });

  board('room', 'Living room', groups[1].id, 'home', 12, (k) => {
    k.text(0, -80, 500, 'Living room', 40, { bold: true, font: 'bricolage' });
    const room = k.frame(0, 0, 720, 480, 'Plan, 6 × 4 m', 'grey');
    const things = [k.shape(30, 330, 280, 110, 'Sofa', 'green'), k.shape(120, 200, 130, 80, 'Table', 'orange', { kind: 'ellipse' }), k.shape(560, 40, 120, 300, 'Shelf', 'blue'), k.shape(380, 380, 90, 90, 'Lamp?', 'yellow', { kind: 'ellipse', fill: 'none' })];
    k.into(room, ...things);
    k.pen(300, 60, [0, 0, 60, 4, 120, 0, 180, 6, 176, 60, 180, 120, 110, 116, 50, 122, 2, 118, 6, 60, 0, 0], 'grey', 4);
    k.note(760, 0, 'Warm white, not cold', 'yellow');
    k.note(760, 200, 'Measure the door before we buy the sofa!', 'pink');
    k.link(760, 400, 'https://example.com/lamps/paper', 'A paper lamp');
  });

  board('ideas', 'Ideas', null, null, 20, (k) => {
    const list = [['A map of all our notes', 'yellow'], ['A quiet hour, every day at ten', 'green'], ['Postcards instead of a newsletter', 'pink'], ['A shelf that shows the season', 'blue'], ['Lunch with someone new each month', 'orange'], ['Learn to whistle', 'grey']];
    list.forEach(([t, color], i) => k.note((i % 3) * 210, Math.floor(i / 3) * 210, t, color, { r: [-2, 1.5, -1, 2, -1.5, 1][i] }));
    k.image(660, 0, 420, PICTURES.night);
    k.text(660, 300, 420, 'Not now is also an answer.', 26, { font: 'literata' });
  });

  const tray = [
    { id: 'demo-tray-1', kind: 'image', body: { asset: PICTURES.dusk, w: PICTURE_SIZE.w, h: PICTURE_SIZE.h }, device: 'share' },
    { id: 'demo-tray-2', kind: 'link', body: { url: 'https://example.com/recipes/rye-bread', title: 'Rye bread, slowly' }, device: 'share' },
    { id: 'demo-tray-3', kind: 'text', body: { text: 'The hut has room for four, not for five' }, device: 'share' },
  ];
  return { groups, boards, tray };
}

/** Everything, for a person whose day is `today` and whose clock says `nowMin`. `keysFor(n)`: n keys
 *  for the order on a canvas, from the back to the front. */
export function demo(today, nowMin, keysFor) {
  return {
    today,
    tags: TAGS,
    ...tasks(today, dice(11)),
    events: events(today),
    notes: notes(today),
    weekPages: weekPages(today),
    journal: journal(today, dice(23)),
    cycle: cycle(today, dice(31)),
    consistency: consistency(today, dice(47)),
    fitness: fitness(today, nowMin, dice(59)),
    canvas: canvases(today, keysFor),
  };
}
