import { desktop } from './desktop';
import { Signal } from './signal';

/* Where the data of Bento is, for the Windows app (Settings, Hosting; desktop/src-tauri/src/hosting.rs):
 * on this PC, then the server runs inside the app, or on a server of the person. And the person's
 * other devices, which use this PC as their server. A browser and the phone have none of it. */

export interface HostDevice {
  id: string;
  name: string;
  kind: 'phone' | 'desktop';
  /** When it last asked (ms). */
  seen: number;
}

export interface HostInfo {
  /** The data is on this PC. */
  here: boolean;
  server: string | null;
  folder: string;
  size: number | null;
  /** When the last copy was made (ms). */
  copy: number | null;
  /** There is a Bento on this PC, whether it is used or not. */
  data: boolean;
  /** The person moved, and the data is still to come along. */
  carry: 'in' | 'out' | null;
  share: {
    on: boolean;
    state: 'off' | 'wait' | 'missing' | 'out' | 'https' | 'on' | 'failed';
    more: string | null;
    address: string | null;
    qr: { size: number; path: string } | null;
    devices: HostDevice[];
  };
}

export interface HostingBridge {
  info(): Promise<HostInfo>;
  /** Use the data on this PC from now on; Bento starts again. `carry`: only open it, for a move. */
  here(carry?: boolean): Promise<void>;
  look(address: string): Promise<{ address: string; version: string }>;
  server(address: string, carry: boolean): Promise<void>;
  carried(): Promise<void>;
  /** The data on this PC, asked by the page of another server while the person moves. Base64. */
  ask(method: string, path: string, headers: [string, string][], body: string): Promise<{ status: number; type: string; body: string }>;
  folder(): Promise<string | null>;
  showFolder(): Promise<void>;
  copy(): Promise<number | null>;
  share(on: boolean): Promise<void>;
  tailscale(): Promise<void>;
  answer(id: string, yes: boolean): Promise<boolean>;
  remove(id: string): Promise<void>;
  prove(): Promise<'yes' | 'no' | 'none'>;
}

export const hosting = desktop?.hosting;

export const hostInfo = new Signal<HostInfo | null>(null);
export const readHost = async (): Promise<void> => {
  if (hosting) hostInfo.set(await hosting.info());
};

/** The name of the Bento a page shows (`email` in lib/app.ts): on a PC it is no person's address. */
export const isOnPc = (who: string): boolean => who.startsWith('pc:');

/** A move that the person asked for: "out" of this PC (the page of the new server does it, when it
 *  opens the first time) or "in" (lib/move.ts). */
export const moving = new Signal<'in' | 'out' | null>(null);

export interface JoinAsk {
  id: string;
  code: string;
  name: string;
  kind: 'phone' | 'desktop';
}
/** Another device wants to use this PC as its server, and shows this code. */
export const joining = new Signal<JoinAsk | null>(null);

/** Forgot PIN on a PC: Windows asks whether it is the person. An error says why not. */
export async function proveByWindows(): Promise<void> {
  const said = (await hosting?.prove()) ?? 'none';
  if (said === 'none') throw new Error('Bento asks Windows Hello whether it is you, and it is not set up on this PC: Windows Settings, Accounts, Sign-in options.');
  if (said !== 'yes') throw new Error('Windows did not confirm that it is you.');
}

export function initHosting(): void {
  if (!hosting) return;
  void readHost().then(() => hostInfo.value?.carry === 'out' && !hostInfo.value.here && moving.set('out'), () => undefined);
  window.addEventListener('hq-join', (e) => joining.set((e as CustomEvent<JoinAsk>).detail));
  window.addEventListener('hq-join-over', (e) => joining.value?.id === (e as CustomEvent<{ id: string }>).detail.id && joining.set(null));
  window.addEventListener('hq-joined', () => void readHost().catch(() => undefined));
}
