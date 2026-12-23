import { later } from '../../lib/later';
import type { PageProps, Plugin } from '../../lib/plugins';
import { MoreChoice, ViewChoice } from './Choices';
import { Picture } from './picture';
import { byWeek } from './prefs';
import { ConnectionCard, DataCard, ShowCard } from './settings';
import { live } from './store';

const FitnessView = later(() => import('./FitnessView').then((m) => m.FitnessView));

/* Fitness: the data of the person's Garmin watch, read by the server with the
 * person's own key of Garmin's Personal API. The day as cards or as one line of time, the week,
 * and the trends. No PIN. */

const fitness: Plugin = {
  id: 'fitness',
  name: 'Fitness',
  icon: 'watch',
  text: 'Sleep, heart, energy and activities from your Garmin watch.',
  author: 'Angelo Tsiflas',
  page: FitnessView,
  picture: Picture,
  // Day and Week are the page of a week; Trends is not.
  byWeek,
  // On a PC the views stand at the left of the first line, their choices at its right. (In one
  // column both stand over the page: FitnessView.)
  lead: ({ mobile }: PageProps) => (mobile ? null : <ViewChoice />),
  head: ({ mobile }: PageProps) => (mobile ? null : <MoreChoice mobile={false} />),
  settings: [ConnectionCard, ShowCard, DataCard],
  start: () => {
    live(true);
    return () => live(false);
  },
};

export default fitness;
