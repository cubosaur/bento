import { useEffect } from 'react';
import { desktop } from '../lib/desktop';
import { askWindows, windowsSays } from '../lib/notify';
import { useSignal } from '../lib/signal';
import { Icon } from './Icon';

/* Windows has notifications off (version 1.118): one
 * warning at the top of each page of Settings that has something about notifications.
 * What is about them under it works as always, for the reminders inside Bento: it is
 * not greyed out. */

/** True while Windows shows no message of Bento. The page that asks looks again every moment, so
 *  the warning goes as soon as the switch of Windows is on, also with both windows side by side. */
export function useWindowsOff(): boolean {
  const says = useSignal(windowsSays);
  useEffect(() => {
    if (!desktop?.notifyState) return;
    askWindows();
    const timer = window.setInterval(askWindows, 1500);
    return () => window.clearInterval(timer);
  }, []);
  return says !== 'on';
}

/** The warning. Put it first on the page, while useWindowsOff() is true. */
export function WindowsOff() {
  const says = useSignal(windowsSays);
  return (
    <section className="set-card panel nt-warn" role="status">
      <span className="nt-warn-ico">
        <Icon name="bellOff" size={22} />
      </span>
      <span className="set-text">
        <b>{says === 'app' ? 'Windows notifications are off for Bento' : 'Windows notifications are off'}</b>
        <span className="dim">Reminders only show inside Bento, while its window is open.</span>
      </span>
      {desktop?.openNotifySettings && (
        <button className="btn" onClick={() => void desktop?.openNotifySettings?.().catch(() => undefined)}>
          Open Windows settings
        </button>
      )}
    </section>
  );
}
