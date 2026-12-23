import { Choice } from '../../components/SettingsKit';
import { useSignal } from '../../lib/signal';
import { prefs, setPrefs, type Layout, type Range, type View } from './prefs';
import { state } from './store';

/* What can be picked in the head of Fitness (in one column: over the page). */

export function ViewChoice() {
  const { view } = useSignal(prefs);
  // (Nothing was read yet: nothing to pick.)
  if (!useSignal(state).first) return null;
  return (
    <Choice<View>
      label="View"
      value={view}
      onChange={(v) => setPrefs({ view: v })}
      options={[
        { id: 'day', label: 'Day' },
        { id: 'week', label: 'Week' },
        { id: 'trends', label: 'Trends' },
      ]}
    />
  );
}

/** What the view that is open has to pick: how the day is drawn, how far back the trends go. */
export function MoreChoice({ mobile }: { mobile: boolean }) {
  const { view, layout, range } = useSignal(prefs);
  if (!useSignal(state).first) return null;
  if (view === 'day')
    return (
      <Choice<Layout>
        label="The day as"
        value={layout}
        onChange={(l) => setPrefs({ layout: l })}
        options={[
          { id: 'cards', label: 'Cards' },
          { id: 'line', label: 'Timeline' },
        ]}
      />
    );
  if (view === 'trends')
    return (
      <Choice<Range>
        label="How far back"
        value={range}
        onChange={(r) => setPrefs({ range: r })}
        options={[
          { id: 28, label: mobile ? '4 wk' : '4 weeks' },
          { id: 91, label: mobile ? '3 mo' : '3 months' },
          { id: 364, label: mobile ? '1 yr' : '1 year' },
        ]}
      />
    );
  return null;
}
