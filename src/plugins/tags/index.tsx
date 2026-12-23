import { later } from '../../lib/later';
import type { Plugin } from '../../lib/plugins';
import { Picture } from './picture';
import { SubTagsCard } from './settings';

const TagsView = later(() => import('./TagsView').then((m) => m.TagsView));

/* Tags: a name and a colour for tasks, events and notes, in categories. The tags themselves
 * are shared (lib/tags.ts, components/TagPicker.tsx): every plugin shows and sets them. This
 * plugin is the page where they are made, and it is what says that tags exist (`tags`): while it
 * is off, nothing has a tag anywhere. */

const tags: Plugin = {
  id: 'tags',
  name: 'Tags',
  icon: 'tag',
  text: 'Categories and colours for tasks, events and notes.',
  author: 'Angelo Tsiflas',
  page: TagsView,
  picture: Picture,
  // The switch that hides the sub-tags.
  settings: [SubTagsCard],
  offers: { tags: true },
};

export default tags;
