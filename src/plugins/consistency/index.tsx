import { later } from '../../lib/later';
import type { Plugin } from '../../lib/plugins';
import { Picture } from './picture';
import { StreakCard } from './settings';
import { load } from './store';

const ConsistencyView = later(() => import('./ConsistencyView').then((m) => m.ConsistencyView));

/* Consistency: routines, self-care and good habits by day, week and month. */

const consistency: Plugin = {
  id: 'consistency',
  name: 'Consistency',
  icon: 'ring',
  text: 'Routines, self-care and good habits, by day, week and month.',
  author: 'Angelo Tsiflas',
  page: ConsistencyView,
  picture: Picture,
  byWeek: true,
  settings: [StreakCard],
  // (So it is on this device when there is no connection.)
  start: () => void load(),
};

export default consistency;
