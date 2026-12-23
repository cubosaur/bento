import { later } from '../../lib/later';
import { primeNotes } from '../../lib/notes';
import type { Plugin } from '../../lib/plugins';
import { Picture } from './picture';

const AchievementsView = later(() => import('./AchievementsView').then((m) => m.AchievementsView));

/* Achievements: what went well, written down as it happens. */

const achievements: Plugin = {
  id: 'achievements',
  name: 'Achievements',
  icon: 'award',
  text: 'What went well, by month or year: the list for review time.',
  author: 'Angelo Tsiflas',
  page: AchievementsView,
  picture: Picture,
  // (So they are on this device when there is no connection.)
  start: () => void primeNotes('achievement'),
};

export default achievements;
