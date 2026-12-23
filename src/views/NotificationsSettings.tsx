import type { CSSProperties } from 'react';
import { Icon } from '../components/Icon';
import { InPluginCard } from '../components/SettingsKit';
import { useWindowsOff, WindowsOff } from '../components/WindowsOff';
import { usePlugins } from '../lib/plugins';

/* Settings, Notifications: what the plugins tell at a time, in one
 * place. Each plugin that is on and has something to tell (lib/plugins.tsx: `notifications`) has
 * a card under its name, and its SetCards are the parts of that card: Calendar the notification
 * before an event, Journal the reminder to write. A plugin that is off is not here; what it
 * kept is back with it. While Windows has notifications off, a warning stands over them; they work
 * all the same, for the reminders inside Bento (components/WindowsOff.tsx). */

export function NotificationsSettings() {
  const { shown } = usePlugins();
  const tellers = shown.filter((p) => p.notifications?.length);
  const off = useWindowsOff();
  return (
    <>
      {off && <WindowsOff />}
      {tellers.map((p, i) => (
        <section key={p.id} className="set-card panel nt-card set-slot" style={{ '--i': i } as CSSProperties}>
          <h3 className="nt-head">
            <Icon name={p.icon} />
            {p.name}
          </h3>
          <InPluginCard.Provider value={true}>
            <div className="nt-body">
              {p.notifications!.map((Card, n) => (
                <Card key={n} />
              ))}
            </div>
          </InPluginCard.Provider>
        </section>
      ))}
    </>
  );
}
