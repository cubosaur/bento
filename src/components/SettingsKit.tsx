import { createContext, useContext, type ReactNode } from 'react';
import { TOUCH_DEVICE } from '../lib/app';
import { Icon, type IconName } from './Icon';

/* The parts of a page of Settings: a card, an option with a switch, an option with a few
 * choices. The categories of Settings use them (views/SettingsView.tsx), and so do the settings
 * of a plugin (`settings` of lib/plugins.tsx: each one is a SetCard). */

/** True inside the card of a plugin (Settings, Plugins on a PC): its settings are parts of that
 *  card with a small heading, not cards of their own. */
export const InPluginCard = createContext(false);

/** One group of options under a title: a card, or a part of the card of its plugin. */
export function SetCard({ title, children }: { title: string; children: ReactNode }) {
  const inside = useContext(InPluginCard);
  if (inside) {
    return (
      <section className="pl-sec">
        <h4>{title}</h4>
        {children}
      </section>
    );
  }
  return (
    <section className="set-card panel">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** One option with a switch: its name, a line that says what it does, and the switch at the right. */
export function SwitchRow({ title, text, checked, disabled, onChange }: { title: string; text?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={`set-switch${disabled ? ' off' : ''}`}>
      <span className="set-text">
        <b>{title}</b>
        {text && <span className="dim">{text}</span>}
      </span>
      <input className="switch" type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** An option with a few choices: its name at the left, the choices at the right. */
export function OptionRow({ title, text, off, className = '', children }: { title: string; text?: ReactNode; off?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={`set-switch set-opt${off ? ' off' : ''} ${className}`}>
      <span className="set-text">
        <b>{title}</b>
        {text && <span className="dim">{text}</span>}
      </span>
      {children}
    </div>
  );
}

/** A few choices next to each other, one of them picked. With an `icon` a choice shows only
 *  its icon, and its label is the tip. A touch device shows no tips: there every choice has its
 *  icon and its word, in a row of its own under the name (1.59).
 *  `glyph` is drawn as an icon is (the letters of Text size, 1.115). `preview`: a picture of what the
 *  choice gives, as its tip (lib/tips.ts). */
export function Choice<T extends string | number>({ label, value, options, disabled, className, onChange }: { label: string; value: T; options: { id: T; label: string; icon?: IconName; glyph?: ReactNode; preview?: ReactNode }[]; disabled?: boolean; className?: string; onChange: (value: T) => void }) {
  const words = TOUCH_DEVICE && options.some((o) => o.icon || o.glyph);
  return (
    <div className={`seg small${words ? ' words' : ''}${className ? ` ${className}` : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.id)}
          role="radio"
          aria-checked={value === o.id}
          aria-label={(o.icon || o.glyph) && !words ? o.label : undefined}
          title={o.preview || ((o.icon || o.glyph) && !words) ? o.label : ''}
          className={`${value === o.id ? 'active' : ''}${(o.icon || o.glyph) && !words ? ' seg-icon' : ''}`}
          disabled={disabled}
          onClick={() => onChange(o.id)}
        >
          {o.icon && <Icon name={o.icon} size={16} />}
          {o.glyph}
          {(!(o.icon || o.glyph) || words) && <span>{o.label}</span>}
          {o.preview && (
            <span className="tip-art" hidden aria-hidden="true">
              {o.preview}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
