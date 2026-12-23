import { useEffect, useState, type FormEvent } from 'react';
import { SwitchDialog, WHY } from '../components/HostDialogs';
import { Icon } from '../components/Icon';
import { APP_VERSION, shortVersion } from '../components/Panels';
import { SwitchRow } from '../components/SettingsKit';
import { fmtTime } from '../lib/dates';
import { hosting, hostInfo, readHost, type HostInfo } from '../lib/hosting';
import { toast, useSignal } from '../lib/signal';

/* Settings, Hosting (the Windows app): where the data is, its folder and copies, and the person's
 * other devices (lib/hosting.ts). */

const mb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${Math.round(n / 1e6)} MB`);
/** "today 03:30", "yesterday 18:20", "12 December". */
function when(ms: number): string {
  const d = new Date(ms);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days > 1) return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  return `${days ? 'yesterday' : 'today'} ${fmtTime(d.getHours() * 60 + d.getMinutes())}`;
}
const seen = (ms: number) => (Date.now() - ms < 3 * 60_000 ? 'Now' : when(ms).replace(/^./, (c) => c.toUpperCase()));

export function HostingSettings() {
  const info = useSignal(hostInfo);
  /** The place that is picked, when it is not the one in use yet. */
  const [picked, setPicked] = useState<'server' | null>(null);
  const [ask, setAsk] = useState<{ to: 'pc' | 'server'; address?: string } | null>(null);

  // (Tailscale starts, a device comes: looked at while the page shows.)
  useEffect(() => {
    const look = () => void readHost().catch(() => undefined);
    look();
    const t = window.setInterval(look, 2500);
    return () => window.clearInterval(t);
  }, []);
  if (!info || !hosting) return null;
  const own = picked === 'server' || !info.here;
  const box = (id: 'pc' | 'server', icon: string, title: string, text: string, on: boolean, onPick: () => void) => (
    <button key={id} className={`pickbox${on ? ' on' : ''}`} aria-pressed={on} onClick={onPick}>
      <Icon name={icon} size={20} />
      <span>
        <b>{title}</b>
        <span className="dim">{text}</span>
      </span>
    </button>
  );
  return (
    <>
      <div className="set-slot pickboxes">
        {box('pc', 'desktop', 'On this PC', 'Works without an account and without internet.', !own, () => (info.here ? setPicked(null) : setAsk({ to: 'pc' })))}
        {box('server', 'cloud', 'On my own server', 'Another PC with Bento, or a server you set up.', own, () => info.here && setPicked('server'))}
      </div>
      {own ? <ServerCard info={info} onUse={(address) => setAsk({ to: 'server', address })} /> : <><DataCard info={info} /><DevicesCard info={info} /></>}
      {ask && <SwitchDialog {...ask} onClose={() => setAsk(null)} />}
    </>
  );
}

function DataCard({ info }: { info: HostInfo }) {
  const [busy, setBusy] = useState(false);
  const change = () => {
    setBusy(true);
    hosting!
      .folder()
      .then((to) => to && toast(`Bento keeps its data in ${to} now.`), (err) => toast(WHY[String(err)] ?? 'The folder could not be changed.', true))
      .then(readHost)
      .finally(() => setBusy(false));
  };
  const copy = () => {
    setBusy(true);
    hosting!.copy().then(readHost, () => toast('The backup could not be made.', true)).finally(() => setBusy(false));
  };
  return (
    <section className="set-card panel set-slot">
      <h3>Data</h3>
      <div className="set-row">
        <span className="set-text">
          <b>Folder</b>
          <span className="dim">
            {info.folder}
            {info.size ? ` · ${mb(info.size)}` : ''}
          </span>
        </span>
        <span className="set-actions">
          <button className="btn" onClick={() => void hosting!.showFolder()}>
            Show
          </button>
          <button className="btn" disabled={busy} onClick={change}>
            Change
          </button>
        </span>
      </div>
      <div className="set-row">
        <span className="set-text">
          <b>Backup</b>
          <span className="dim">Every night, the last 30 are kept · {info.copy ? when(info.copy) : 'none yet'}</span>
        </span>
        <span className="set-actions">
          <button className="btn" disabled={busy} onClick={copy}>
            Back up now
          </button>
        </span>
      </div>
    </section>
  );
}

function DevicesCard({ info }: { info: HostInfo }) {
  const s = info.share;
  const set = (on: boolean) => {
    hostInfo.set({ ...info, share: { ...s, on, state: on ? 'wait' : 'off' } });
    hosting!.share(on).then(readHost, () => toast('That did not work. Try again.', true));
  };
  const again = () => void hosting!.share(true).then(readHost, () => undefined);
  const row = (text: string, detail: string | null, button?: string, onClick?: () => void) => (
    <div className="set-row">
      <span className="set-text">
        <b>{text}</b>
        {detail && <span className="dim">{detail}</span>}
      </span>
      <span className="set-actions">
        {button && (
          <button className="btn" onClick={onClick}>
            {button}
          </button>
        )}
        <button className="btn" onClick={again}>
          Try again
        </button>
      </span>
    </div>
  );
  return (
    <section className="set-card panel set-slot">
      <h3>Other devices</h3>
      <div className="set-switches">
        <SwitchRow title="Use Bento on my other devices" text="With Tailscale. This PC must be on for them to sync." checked={s.on} onChange={set} />
      </div>
      {s.state === 'wait' && <p className="dim">Connecting to Tailscale…</p>}
      {s.state === 'missing' && row('Tailscale is not on this PC', 'It connects your own devices, and nobody else. Install it here and on the other device, with the same account.', 'Get Tailscale', () => void hosting!.tailscale())}
      {s.state === 'out' && row('Tailscale is not connected', 'Open it next to the clock and sign in.')}
      {s.state === 'https' && row('Tailscale needs HTTPS', 'Allow it once on its website.', 'Open the website', () => void hosting!.tailscale())}
      {s.state === 'failed' && row('Tailscale did not connect', s.more)}
      {s.state === 'on' && s.address && (
        <>
          <div className="set-row">
            <b>Tailscale</b>
            <span className="grow" />
            <span className="ok-text">
              <Icon name="check" size={15} />
              Connected
            </span>
          </div>
          <div className="host-qr">
            {s.qr && (
              <svg viewBox={`-2 -2 ${s.qr.size + 4} ${s.qr.size + 4}`} role="img" aria-label="The address as a code to scan">
                <rect x="-2" y="-2" width={s.qr.size + 4} height={s.qr.size + 4} rx="1.5" fill="#fff" />
                <path d={s.qr.path} fill="#111" />
              </svg>
            )}
            <span className="set-text">
              <b>Scan this with the other device</b>
              <span className="dim">or type the address there</span>
              <span className="host-at">
                <code className="selectable">{s.address}</code>
                <button className="icon-btn" title="Copy" aria-label="Copy the address" onClick={() => void navigator.clipboard.writeText(s.address!).then(() => toast('Copied'))}>
                  <Icon name="copy" size={15} />
                </button>
              </span>
            </span>
          </div>
        </>
      )}
      {s.devices.map((d) => (
        <div className="set-row" key={d.id}>
          <Icon name={d.kind} size={17} />
          <span className="set-text">
            <b>{d.name}</b>
            <span className="dim">{seen(d.seen)}</span>
          </span>
          <button className="btn danger" onClick={() => void hosting!.remove(d.id).then(readHost)}>
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}

function ServerCard({ info, onUse }: { info: HostInfo; onUse: (address: string) => void }) {
  const [address, setAddress] = useState(info.server?.replace(/\/$/, '') ?? '');
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = !info.here && address.trim() === info.server?.replace(/\/$/, '');
  const check = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSaid(null);
    hosting!
      .look(address)
      .then(
        (at) => {
          setAddress(at.address);
          setSaid({ ok: true, text: at.version ? `Bento ${shortVersion(at.version)} found` : 'Bento found' });
          if (!mine) onUse(at.address);
        },
        (err) => setSaid({ ok: false, text: (WHY[String(err)] ?? WHY.unreachable).replace(/\.$/, '') }),
      )
      .finally(() => setBusy(false));
  };
  const state = said ?? (mine ? { ok: true, text: `Connected · Bento ${shortVersion(APP_VERSION)}` } : null);
  return (
    <section className="set-card panel set-slot">
      <h3>Server</h3>
      <form className="host-server" onSubmit={check}>
        <input className="field" type="url" aria-label="Address" placeholder="https://" spellCheck={false} autoComplete="off" value={address} onChange={(e) => (setAddress(e.target.value), setSaid(null))} />
        <button className="btn" disabled={busy || !address.trim()}>
          {busy ? 'Looking…' : 'Check'}
        </button>
      </form>
      <p className={state?.ok ? 'ok-text' : 'bad-text'} role="status">
        {state?.ok && <Icon name="check" size={15} />}
        {state?.text ?? ''}
      </p>
    </section>
  );
}
