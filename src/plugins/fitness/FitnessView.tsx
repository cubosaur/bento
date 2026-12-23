import { useEffect, useState } from 'react';
import { addDays, DAY_NAMES, DAY_SHORT, daysBetween, fromIso, mondayOf, todayIso, weekdayOf } from '../../lib/dates';
import type { PageProps } from '../../lib/plugins';
import { useSignal } from '../../lib/signal';
import { ConnectForm } from './Connect';
import { DayCards } from './DayCards';
import { DayLine } from './DayLine';
import { MoreChoice, ViewChoice } from './Choices';
import { measure, points } from './measures';
import { prefs, setPrefs } from './prefs';
import { activitiesOf, changed, loadCurves, loaded, reading, refresh, state } from './store';
import { askedTrend, Trends } from './Trends';
import { WeekRows } from './WeekRows';

/* The page of Fitness: what the Garmin watch has measured.
 * Which view shows, how
 * the day is drawn and how far back the trends go stand in the head of the page on a PC, over the
 * page on a phone. The week is the one of the head, as on the other pages of a week. */

export function FitnessView({ mobile, start, setStart }: PageProps) {
  const s = useSignal(state);
  const isLoaded = useSignal(loaded);
  const busy = useSignal(reading);
  const { view, layout } = useSignal(prefs);
  useSignal(changed);
  const [today, setToday] = useState(todayIso);
  /** The day of the week that is picked (0 Monday): the same one in every week, today at first. */
  const [picked, setPicked] = useState(() => weekdayOf(today));
  const last = Math.min(6, daysBetween(start, today));
  const at = Math.min(picked, last);
  const day = at >= 0 ? addDays(start, at) : null;

  // The page shows, or the window comes back: how it is, the days, and Garmin when it is time.
  useEffect(() => {
    void refresh();
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      setToday(todayIso());
      void refresh();
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);

  // The curves of the day that is open. (Asked for again after a reading: the day goes on.)
  const version = changed.value;
  useEffect(() => {
    if (view === 'day' && day && isLoaded) void loadCurves(day);
  }, [view, day, isLoaded, version]);

  const openTrend = (id: string) => {
    askedTrend.set(id);
    // (Far enough back to have a line: VO2 max comes once in a few weeks.)
    const ranges = ([28, 91, 364] as const).filter((r) => r >= prefs.value.range);
    const range = ranges.find((r) => points(measure(id), addDays(today, 1 - r), today).length > 1);
    setPrefs({ view: 'trends', ...(range && { range }) });
  };
  const openDay = (d: string) => {
    setStart(mondayOf(d));
    setPicked(weekdayOf(d));
    setPrefs({ view: 'day' });
  };

  if (!s.known || (!isLoaded && !s.error)) return <div className="ft" />;
  const nothing = !s.first;
  if (!s.connected && nothing) {
    return (
      <div className="ft">
        <div className="empty-state panel">
          <p>Connect Garmin to see your sleep, heart, energy and activities here.</p>
          <ConnectForm />
        </div>
      </div>
    );
  }
  /** How far the first reading is: from today back to the first day. */
  const span = s.first ? Math.max(1, daysBetween(s.first, today)) : 0;
  const done = s.first && s.back ? Math.min(1, daysBetween(s.back, today) / span) : 0;
  const bar = busy && (nothing || s.more) && (
    <div className="ft-wait" role="status" aria-label="Reading Garmin">
      <div className="ti-bar">
        <i style={{ width: `${Math.round(8 + 92 * done)}%` }} />
      </div>
    </div>
  );
  const readAt = s.at ? new Date(s.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : null;
  return (
    <div className="ft">
      <div className="ft-in">
        {mobile && (
          <div className="ft-tools">
            <ViewChoice />
            <MoreChoice mobile />
          </div>
        )}
        {bar}
        {s.keyBad ? (
          <div className="ft-bad panel">
            <p>{s.error}.</p>
            <ConnectForm replace />
          </div>
        ) : (
          s.error && (
            <p className="ft-err" role="status">
              {s.error}.{readAt && ` Last read: ${readAt}.`}
            </p>
          )
        )}
        {!nothing && view === 'day' && (
          <>
            <div className="ft-strip" role="tablist" aria-label="The days of the week">
              {DAY_SHORT.map((name, i) => {
                const d = addDays(start, i);
                const some = activitiesOf(d).length > 0;
                return (
                  <button key={d} role="tab" aria-selected={i === at} aria-label={`${DAY_NAMES[i]} ${fromIso(d).getDate()}${some ? ', with an activity' : ''}`} className={`jr-d${i === at ? ' sel' : ''}${d === today ? ' today' : ''}${some ? ' act' : ''}`} disabled={i > last} onClick={() => setPicked(i)}>
                    <small>{name}</small>
                    <b>{fromIso(d).getDate()}</b>
                    <i />
                  </button>
                );
              })}
            </div>
            {day && (layout === 'line' ? <DayLine key={day} day={day} today={today} mobile={mobile} openTrend={openTrend} /> : <DayCards key={day} day={day} today={today} openTrend={openTrend} />)}
          </>
        )}
        {!nothing && view === 'week' && <WeekRows start={start} today={today} mobile={mobile} openDay={openDay} openTrend={openTrend} />}
        {!nothing && view === 'trends' && <Trends today={today} mobile={mobile} />}
      </div>
    </div>
  );
}
