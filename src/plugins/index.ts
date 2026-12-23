import { registerPlugins } from '../lib/plugins';
import achievements from './achievements';
import calendar from './calendar';
import canvas from './canvas';
import consistency from './consistency';
import cycle from './cycle';
import fitness from './fitness';
import journal from './journal';
import meetings from './meetings';
import notes from './notes';
import tags from './tags';

/* The plugins of Bento, in the order of a new person (lib/plugins.tsx). The one file that names
 * them: a new plugin is a folder here and a line below. */
registerPlugins([notes, calendar, meetings, achievements, tags, journal, cycle, consistency, fitness, canvas]);
