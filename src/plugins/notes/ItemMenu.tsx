import { useState } from 'react';
import { DateField, DatePick } from '../../components/DateField';
import { Icon } from '../../components/Icon';
import { Floating } from '../../components/ItemMenus';
import { TAG_MENU_W, TagList, TagMark, tagVar } from '../../components/TagPicker';
import type { Item, Rule, Series } from '../../lib/api';
import { DAY_NAMES, DAY_SHORT, addDays, fromIso, longDate, mondayOf, todayIso, weekdayOf } from '../../lib/dates';
import { toast } from '../../lib/signal';
import { useTags, useTagsOn } from '../../lib/tags';
import { undo, undoChoice } from '../../lib/undo';
import { describe, presetsFor, sameRule } from './repeat';
import { foldAll, useFolded } from './taskFold';
import type { Week } from './useWeek';

/** The right-click menu of a task (on a phone: touch and hold): its tag, how it repeats, a move
 *  to tomorrow (the next day), to next week or to a date, drop and delete. Tag, Repeat and Move open in the same menu. What is in it is
 *  about the task only. It opens where the pointer was (at), or under a mark of the row (anchor)
 *  with that mark's part showing (start). `group`: the tasks that are picked together with this
 *  one (a frame dragged over them): a choice is then for all of them, and Repeat is not there. */
export function ItemMenu({ at, anchor, start = 'main', item, group, week, onClose }: { at?: { x: number; y: number }; anchor?: HTMLElement; start?: 'main' | 'tag' | 'repeat' | 'date'; item: Item; group?: Item[]; week: Week; onClose: () => void }) {
  const tree = useTags();
  const tagsOn = useTagsOn();
  /** The part that shows: the menu itself, or one of its parts (a mark at the end of the row opens its part at once). */
  const [mode, setMode] = useState<'main' | 'tag' | 'repeat' | 'date'>(start);
  const all = group && group.length > 1 ? group : [item];
  const many = all.length > 1;
  /** Without the sub-items of a task that is picked itself: they go where it goes. */
  const tops = all.filter((i) => !i.parentId || !all.some((p) => p.id === i.parentId));
  const series = item.seriesId ? week.series.find((s) => s.id === item.seriesId) : undefined;
  const tag = tree.get(item.tagId);
  const sameTag = all.every((i) => i.tagId === item.tagId);
  const dropped = all.every((i) => i.state === 'dropped');
  // Tomorrow from today, and the Monday of the week after this one (1.55). A task
  // that is not on today moves to the day after its own: "Move to next day" (1.68).
  const today = todayIso();
  const fromToday = tops.every((i) => i.day === today);
  const nextMonday = addDays(mondayOf(today), 7);
  // Collapse all and Expand all (1.72): the tasks of the week with sub-tasks.
  const folded = useFolded();
  const parents = week.items.filter((i) => !i.parentId && week.items.some((k) => k.parentId === i.id)).map((i) => i.id);

  /** Each task to the day `to` gives for it. */
  const moveEach = (to: (i: Item) => string) => {
    const moved = tops.filter((i) => i.day !== to(i));
    for (const i of moved) week.moveToDay(i.id, to(i));
    const days = new Set(moved.map(to));
    if (moved.length) {
      const where = days.size === 1 ? longDate([...days][0]) : 'the next day';
      toast(many ? `Moved ${moved.length} tasks to ${where}.` : `Moved to ${where}.`);
    }
    onClose();
  };
  const move = (day: string) => moveEach(() => day);
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const back = (title: string) => (
    <button className="menu-back" onClick={() => setMode('main')} aria-label={`Back from ${title}`}>
      <Icon name="left" size={14} />
      <span className="label">{title}</span>
    </button>
  );

  return (
    // As wide as its longest row: the words of a choice are never cut (1.55).
    <Floating at={at} anchor={anchor} width={mode === 'main' ? 216 : mode === 'tag' ? TAG_MENU_W : 268} grow className={`item-menu${mode === 'tag' ? ' tag-menu' : mode === 'repeat' ? ' repeat-menu' : ''}`} measure={mode} onClose={onClose}>
      {mode === 'main' && (
        <>
          {many && <div className="menu-title menu-count">{all.length} tasks</div>}
          {/* Undo the last step, whatever it was (1.57; Ctrl+Z on a PC). */}
          {((u) => (
            <button role="menuitem" disabled={u.disabled} onClick={act(undo)}>
              <Icon name="undo" size={15} />
              <span className="label">{u.label}</span>
              {u.key && <span className="key">{u.key}</span>}
            </button>
          ))(undoChoice())}
          <div className="sep" />
          {/* (Not while tags are off: the Tags plugin.) */}
          {tagsOn && (
            <button role="menuitem" aria-haspopup="true" onClick={() => setMode('tag')}>
              <Icon name="tag" size={15} />
              <span className="label">Tag</span>
              {tag && sameTag && (
                <span className="key tag-key" style={tagVar(tree, tag.id)}>
                  <TagMark />
                  {tag.name}
                </span>
              )}
              <Icon name="right" size={13} />
            </button>
          )}
          {!item.parentId && !many && (
            <button role="menuitem" aria-haspopup="true" onClick={() => setMode('repeat')}>
              <Icon name="repeat" size={15} />
              <span className="label">Repeat</span>
              {series && <span className="key">{describe(series)}</span>}
              <Icon name="right" size={13} />
            </button>
          )}
          <button role="menuitem" onClick={() => moveEach((i) => addDays(i.day, 1))}>
            <Icon name="next" size={15} />
            <span className="label">{fromToday ? 'Move to tomorrow' : 'Move to next day'}</span>
          </button>
          <button role="menuitem" disabled={tops.every((i) => i.day === nextMonday)} onClick={() => move(nextMonday)}>
            <Icon name="nextWeek" size={15} />
            <span className="label">Move to next week</span>
          </button>
          <button role="menuitem" aria-haspopup="true" onClick={() => setMode('date')}>
            <Icon name="calendar" size={15} />
            <span className="label">Move to date</span>
            <Icon name="right" size={13} />
          </button>
          {parents.length > 0 && (
            <>
              <div className="sep" />
              <button role="menuitem" disabled={parents.every((id) => folded.has(id))} onClick={act(() => foldAll(parents, true))}>
                <Icon name="foldAll" size={15} />
                <span className="label">Collapse all</span>
              </button>
              <button role="menuitem" disabled={!parents.some((id) => folded.has(id))} onClick={act(() => foldAll(parents, false))}>
                <Icon name="unfoldAll" size={15} />
                <span className="label">Expand all</span>
              </button>
            </>
          )}
          <div className="sep" />
          <button role="menuitem" onClick={act(() => all.forEach((i) => (dropped || i.state !== 'dropped') && week.setState(i.id, dropped ? 'open' : 'dropped')))}>
            <Icon name={dropped ? 'restore' : 'strike'} size={15} />
            <span className="label">{dropped ? 'Bring back' : 'Drop'}</span>
          </button>
          <button role="menuitem" className="danger" onClick={act(() => tops.forEach((i) => week.remove(i.id)))}>
            <Icon name="trash" size={15} />
            <span className="label">{many ? `Delete ${all.length} tasks` : 'Delete'}</span>
          </button>
        </>
      )}
      {mode === 'tag' && (
        <>
          {back('Tag')}
          <TagList current={sameTag ? (tag?.id ?? null) : null} onPick={(id) => act(() => all.forEach((i) => week.update(i.id, { tagId: id })))()} />
        </>
      )}
      {mode === 'repeat' && (
        <>
          {back('Repeat')}
          <RepeatChoices item={item} series={series} onSet={(rule) => void week.setRepeat(item.id, rule)} onClose={onClose} />
        </>
      )}
      {mode === 'date' && (
        <>
          {back('Move to date')}
          {/* A click on a day moves the task there. */}
          <DatePick value={many ? null : item.day} onPick={move} />
        </>
      )}
    </Floating>
  );
}

const UNIT_WORDS: Record<Rule['unit'], [string, string]> = { day: ['day', 'days'], week: ['week', 'weeks'], month: ['month', 'months'] };

/** How a task repeats: the ready choices, and Custom for every N days, weeks or months, the days
 *  of the week and a last day. A choice is for this task and the ones after it. (The inside of
 *  the right-click menu of a task.) */
function RepeatChoices({ item, series, onSet, onClose }: { item: Item; series: Series | undefined; onSet: (rule: Rule | null) => void; onClose: () => void }) {
  const presets = presetsFor(item.day);
  const current: Rule | null = series ? { unit: series.unit, every: series.every, weekdays: series.weekdays, until: series.until } : null;
  const preset = current ? presets.findIndex((p) => sameRule(p.rule, current)) : -1;
  const [custom, setCustom] = useState(!!current && preset < 0);
  const [draft, setDraft] = useState<Rule>(() => current ?? { unit: 'week', every: 1, weekdays: [weekdayOf(item.day)], until: null });

  const pick = (rule: Rule | null) => {
    onSet(rule);
    onClose();
  };
  const toggleDay = (d: number) => {
    const days = draft.weekdays.includes(d) ? draft.weekdays.filter((x) => x !== d) : [...draft.weekdays, d].sort((a, b) => a - b);
    // A week needs a day.
    if (days.length) setDraft({ ...draft, weekdays: days });
  };
  const setUnit = (unit: Rule['unit']) => setDraft({ ...draft, unit, weekdays: unit === 'week' ? (draft.weekdays.length ? draft.weekdays : [weekdayOf(item.day)]) : [] });

  return (
    <>
      <button role="menuitemradio" aria-checked={!current} className={current ? '' : 'active'} onClick={() => pick(null)}>
        <span className="label">Does not repeat</span>
      </button>
      {presets.map((p, i) => (
        <button key={p.label} role="menuitemradio" aria-checked={i === preset} className={i === preset ? 'active' : ''} onClick={() => pick(p.rule)}>
          <span className="label">{p.label}</span>
          {p.key && <span className="key">{p.key}</span>}
        </button>
      ))}
      <button role="menuitemradio" aria-checked={!!current && preset < 0} aria-expanded={custom} className={current && preset < 0 ? 'active' : ''} onClick={() => setCustom(!custom)}>
        <span className="label">Custom…</span>
        {series && preset < 0 && !custom && <span className="key">{describe(series)}</span>}
      </button>
      {custom && (
        <form
          className="menu-form"
          onSubmit={(e) => {
            e.preventDefault();
            pick(draft);
          }}
        >
          <div className="sep" />
          <div className="form-row">
            <span className="menu-label">Every</span>
            <input
              className="field num"
              type="number"
              min={1}
              max={99}
              value={draft.every}
              aria-label="Every how many"
              onChange={(e) => setDraft({ ...draft, every: Math.max(1, Math.min(99, Math.round(Number(e.target.value)) || 1)) })}
            />
            {/* Days, weeks or months: a segmented choice (1.63;
                until then the drop list of Windows). */}
            <div className="seg small" role="radiogroup" aria-label="Days, weeks or months">
              {(Object.keys(UNIT_WORDS) as Rule['unit'][]).map((u) => (
                <button key={u} type="button" role="radio" aria-checked={draft.unit === u} className={`wd${draft.unit === u ? ' active' : ''}`} onClick={() => setUnit(u)}>
                  {UNIT_WORDS[u][draft.every === 1 ? 0 : 1]}
                </button>
              ))}
            </div>
          </div>
          {draft.unit === 'week' && (
            <div className="form-row weekdays">
              <span className="menu-label">On</span>
              {/* The days in the frame of a segmented choice; several can be picked. */}
              <div className="seg small" role="group" aria-label="On these days">
                {DAY_SHORT.map((name, d) => (
                  <button key={name} type="button" className={`wd day${draft.weekdays.includes(d) ? ' active' : ''}`} aria-pressed={draft.weekdays.includes(d)} title={DAY_NAMES[d]} aria-label={DAY_NAMES[d]} onClick={() => toggleDay(d)}>
                    {name[0]}
                  </button>
                ))}
              </div>
            </div>
          )}
          {draft.unit === 'month' && <p className="dim form-hint">On day {fromIso(item.day).getDate()} of the month (or its last day).</p>}
          <div className="form-row">
            <span className="menu-label">Until</span>
            <DateField inline clearable clearLabel="No end" min={item.day} value={draft.until} label="The last day (empty: no end)" title="The last day. Empty: it does not end." onChange={(until) => setDraft({ ...draft, until })} />
          </div>
          <div className="form-row end">
            <span className="dim form-hint">From this task on.</span>
            <button type="submit" className="btn primary">
              Done
            </button>
          </div>
        </form>
      )}
    </>
  );
}
