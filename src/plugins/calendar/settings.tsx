import { useRef, useState, type FormEvent } from 'react';
import { Icon } from '../../components/Icon';
import { RowMenu } from '../../components/ItemMenus';
import { OptionRow, SetCard, SwitchRow } from '../../components/SettingsKit';
import { TagChip } from '../../components/TagPicker';
import { ApiError } from '../../lib/api';
import { HOLD_MS, TOUCH_DEVICE, useMenuAt } from '../../lib/app';
import { toast, useSignal } from '../../lib/signal';
import { calendarActions, calendars, feedState } from './gcal';
import { allowNotifications, canNotify } from '../../lib/notify';
import { LEADS, remindPrefs, sendTest, setRemind } from './reminders';

/* The settings of the Calendar plugin (Settings, Plugins; until the plugins the category
 * Calendars of Settings). */

/** Google Calendar: the calendars Bento reads, and a field to link one more by its secret address. */
export function GoogleCalendarCard() {
  const links = useSignal(calendars);
  const state = useSignal(feedState);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    try {
      await calendarActions.add(url.trim());
      setUrl('');
      toast('The calendar is linked. Its events are in the week and in the calendar.');
    } catch (err) {
      toast(`The calendar could not be linked: ${err instanceof ApiError ? err.message : 'no connection'}.`, true);
    } finally {
      setBusy(false);
    }
  };
  const remove = (id: string) => calendarActions.remove(id).catch(() => toast('The calendar could not be removed. Try again.', true));
  /** The menu of a calendar (a right click on its row, or a finger held on it). */
  const menu = useMenuAt();
  const asked = useRef<string | null>(null);

  return (
    <SetCard title="Google Calendar">
      <p className="dim">Bento shows the events of your Google Calendar in the week and in the calendar, and reads them again every two minutes. It only reads: to change an event, change it in Google Calendar.</p>
      {links.map((link) => (
        <div
          key={link.id}
          className="set-row set-item"
          {...menu.bind}
          onContextMenu={(e) => {
            asked.current = link.id;
            menu.bind.onContextMenu(e);
          }}
          onPointerDown={(e) => {
            asked.current = link.id;
            menu.bind.onPointerDown(e);
          }}
        >
          <Icon name="calendar" size={16} />
          <b className="set-cal-name">{link.name}</b>
          <TagChip tagId={link.tagId} onPick={(id) => calendarActions.setTag(link.id, id)} placeholder="Colour: pick a tag" />
          {/* (The one button in a row: a delete here is no step of Undo.) */}
          <button className="icon-btn row-bin" aria-label={`Remove the calendar ${link.name}`} title="Remove calendar" onClick={() => void remove(link.id)}>
            <Icon name="trash" size={15} />
          </button>
        </div>
      ))}
      {menu.at && <RowMenu at={menu.at} width={200} onClose={menu.close} choices={[{ icon: 'trash', label: 'Remove calendar', danger: true, onPick: () => asked.current && void remove(asked.current) }]} />}
      <form className="set-row set-cal-add" onSubmit={add}>
        <input className="field grow" type="url" value={url} placeholder="Secret address in iCal format" aria-label="Secret address in iCal format" autoComplete="off" spellCheck={false} onChange={(e) => setUrl(e.target.value)} />
        <button type="submit" className="btn primary" disabled={!url.trim() || busy}>
          <Icon name="plus" size={15} />
          {busy ? 'Linking…' : 'Link calendar'}
        </button>
      </form>
      <p className="dim form-hint">
        Where to find it: in Google Calendar on a computer, open Settings, pick your calendar at the left, and under "Integrate calendar" copy the "Secret address in iCal format". Keep it to yourself: anyone who has it can read that calendar. Bento keeps it on its server and never shows it again.
      </p>
      {links.length > 0 && (state.error || state.at) && <p className={`form-hint ${state.error ? 'set-error' : 'dim'}`}>{state.error ? `Not read: ${state.error}.` : `Last read at ${new Date(state.at!).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`}</p>}
    </SetCard>
  );
}

/** A notification before an event starts (reminders.ts). */
export function RemindersCard() {
  const prefs = useSignal(remindPrefs);
  const turn = async (on: boolean) => {
    if (on && !(await allowNotifications())) {
      toast('This browser does not let Bento show notifications. Allow them for this site first.', true);
      return;
    }
    setRemind({ on });
  };
  // (Only where this device can show a notification.)
  if (!canNotify) return null;
  return (
    <SetCard title="Before an event">
      <div className="set-switches">
        <SwitchRow title="Notify before an event" text="For every event with a time, of Bento and of your Google calendars." checked={prefs.on} onChange={(on) => void turn(on)} />
        <OptionRow title="Alert time" off={!prefs.on} className="alert-row">
          <AlertTimes value={prefs.leads} disabled={!prefs.on} onChange={(leads) => setRemind({ leads })} />
        </OptionRow>
      </div>
      <div className="set-row">
        <span className="grow" />
        <button className="btn" disabled={!prefs.on} onClick={sendTest}>
          Send a test
        </button>
      </div>
    </SetCard>
  );
}

/** Alert time (1.62): a bell
 *  for At the start, "5 min" for the others, the same on the PC and on a phone, at the right of its
 *  name on the PC. A click picks one; Ctrl+click adds or takes away one, so there can be several
 *  (5 and 15 minutes); on a phone touch and hold does what Ctrl+click does. One stays at least. */
function AlertTimes({ value, disabled, onChange }: { value: number[]; disabled: boolean; onChange: (leads: number[]) => void }) {
  const hold = useRef<number | null>(null);
  const held = useRef(false);
  const toggle = (m: number) => {
    const has = value.includes(m);
    if (has && value.length === 1) return;
    onChange(has ? value.filter((x) => x !== m) : [...value, m]);
  };
  const letGo = (el: HTMLElement) => {
    el.removeAttribute('data-holding');
    if (hold.current !== null) window.clearTimeout(hold.current);
    hold.current = null;
  };
  return (
    <div className="seg small alerts" role="group" aria-label="Alert time">
      {LEADS.map((m) => {
        const on = value.includes(m);
        const word = m ? `${m} minutes before` : 'At the start';
        return (
          <button
            key={m}
            aria-pressed={on}
            aria-label={word}
            title={word}
            className={on ? 'active' : ''}
            disabled={disabled}
            onPointerDown={(e) => {
              if (e.pointerType !== 'touch') return;
              const el = e.currentTarget;
              held.current = false;
              el.setAttribute('data-holding', '');
              hold.current = window.setTimeout(() => {
                hold.current = null;
                held.current = true;
                if (window.bentoAndroid?.buzz) void window.bentoAndroid.buzz().catch(() => {});
                else navigator.vibrate?.(8);
                toggle(m);
              }, HOLD_MS);
            }}
            onPointerUp={(e) => letGo(e.currentTarget)}
            onPointerCancel={(e) => letGo(e.currentTarget)}
            onPointerLeave={(e) => letGo(e.currentTarget)}
            // A held finger is no right click: no menu of the page over it.
            onContextMenu={(e) => TOUCH_DEVICE && e.preventDefault()}
            onClick={(e) => {
              if (held.current) {
                held.current = false;
                return;
              }
              if (e.ctrlKey || e.metaKey) toggle(m);
              else onChange([m]);
            }}
          >
            {m ? (
              `${m} min`
            ) : (
              <>
                <Icon name="bell" size={15} />
                Start
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
