import { ApiError, call, newId } from '../../lib/api';
import { beforeLeave } from '../../lib/desktop';
import { createPinLock, type PinAnswer } from '../../lib/pinLock';
import { draft, draftsOf, onBack, onWindows, own, queue, ready, sent, tellWindows } from '../../lib/outbox';
import { holdSave, settled, track } from '../../lib/saver';
import { Changes, copyDelete, copyGet, copyPut } from '../../lib/store';
import { Signal, toast } from '../../lib/signal';
import { tagHolder } from '../../lib/tags';
import { remember, undoPlace, type Can } from '../../lib/undo';
import { coverOf, wordsOf } from './coverData';
import { CanvasStore, sameThing, Session, stepped, type Changed, type Now } from './doc';
import { dropPreviews } from './media';
import type { CanvasElement } from './model';
import { DEVICE, prefs, setView, view } from './prefs';

/* Canvas on this page: the canvases with their groups, the tray, the canvas that is open, its
 * saves and its lock (the server: worker/index.ts, "canvas").
 *
 * A canvas is read when it is opened. A change of a thing on it waits here (`waiting`) and is
 * saved a moment later, only the things that changed; of one thing the last save wins. While a
 * canvas is open the page asks now and then whether another device changed it. Without a connection
 * the canvases that were opened before are there (`canvas:items:<id>` of lib/store.ts), and what
 * waits is kept over a restart (`draft` of lib/outbox.ts). Of a locked canvas nothing is kept on
 * the device: what waits of it is in memory only.
 *
 * A canvas can be locked. There is one PIN for all of them (lib/pinLock.ts), and which canvases
 * need it is a mark on each. While the lock is closed, nothing of a locked canvas is on the page
 * but its name, its group and its tag. */

export const NAME = 'Canvas';

export interface Board {
  id: string;
  name: string;
  groupId: string | null;
  tagId: string | null;
  locked: boolean;
  /** What its card draws (coverData.ts), and its words for the search. Empty while it is locked. */
  cover: string;
  words: string;
  createdAt: string;
  changedAt: string;
}

export interface Group {
  id: string;
  name: string;
  sort: number;
}

export type TrayItem = { id: string; device: string; at: string } & (
  | { kind: 'image'; asset: string; w: number; h: number }
  | { kind: 'text'; text: string }
  | { kind: 'link'; url: string; title: string }
);

/** Null: not read yet. */
export const boards = new Signal<Board[] | null>(null);
export const groups = new Signal<Group[]>([]);
export const tray = new Signal<TrayItem[]>([]);
/** The canvas that is open, once its page shows. */
export const session = new Signal<Session | null>(null);
/** While a canvas is open, Undo is about it alone (lib/undo.ts). */
const stepsOf = (id: string) => `canvas:${id}`;
session.subscribe(() => undoPlace(session.value ? stepsOf(session.value.id) : ''));

export const boardOf = (id: string): Board | undefined => boards.value?.find((b) => b.id === id);
/** "Untitled" for a canvas without a name. */
export const nameOf = (b: { name: string } | undefined): string => b?.name || 'Untitled';

// ---------- the lock ----------

/** Locked canvases are in Export everything (kept at the server next to the PIN). */
export const inExport = new Signal(false);

export const lock = createPinLock({
  name: NAME,
  api: '/api/canvas',
  header: 'X-Canvas-Key',
  resetKey: 'bento.canvas.reset',
  after: () => prefs.value.lock,
  hidden: () => prefs.value.lockHidden,
  opened: () => {
    // What could not be saved before the door closed.
    for (const id of waiting.keys()) if (boardOf(id)?.locked) void save(id);
    const open = view.value.open;
    if (open && boardOf(open)?.locked) void openSession(open);
  },
  // Locked: nothing of a locked canvas stays on the page.
  closed: () => {
    const s = session.value;
    if (s && boardOf(s.id)?.locked) session.set(null);
    if (clip && !canOpen(boardOf(clip.from))) clip = null;
    dropPreviews((id) => !canOpen(boardOf(id)));
  },
  flush: () => {
    const s = session.value;
    if (s && boardOf(s.id)?.locked) s.finish?.();
    for (const id of [...waiting.keys()]) if (boardOf(id)?.locked) void save(id);
    return [...through];
  },
});

/** What is on its way through the open door (a save, a delete): it closes at the server after them. */
const through = new Set<Promise<unknown>>();
function viaDoor<T>(job: Promise<T>): Promise<T> {
  through.add(job);
  void job.finally(() => through.delete(job));
  return job;
}

/** What was copied on a canvas last, for a paste where the clipboard cannot be read. What came from
 *  a locked canvas goes when the lock closes. */
let clip: { from: string; text: string } | null = null;
export const keepClip = (from: string, text: string): void => void (clip = { from, text });
export const lastClip = (): string => clip?.text ?? '';

export async function readState(): Promise<void> {
  inExport.set((await lock.readState<{ inExport: boolean }>()).inExport);
}

export async function setInExport(on: boolean, pin?: string): Promise<PinAnswer> {
  try {
    inExport.set((await lock.ask<{ inExport: boolean }>('/in-export', lock.send({ on, pin }, 'PUT'))).inExport);
    return { ok: true };
  } catch (err) {
    return lock.pinAnswer(err);
  }
}

/** What is on it can be seen and changed now. */
export const canOpen = (b: Board | undefined): boolean => !!b && (!b.locked || lock.state.value.open);

/** Whether a step of Undo on this canvas can run now; says why not. */
function canRun(id: string): Can {
  const b = boardOf(id);
  if (canOpen(b)) return 'yes';
  toast(b ? `${nameOf(b)} is locked.` : 'That canvas is not there any more.', true);
  return b ? 'later' : 'never';
}

// ---------- the canvases, their groups and the tray ----------

const LIST_COPY = 'canvas:list';
const changes = new Changes();
let copied = false;

const keepCopy = () => copyPut(LIST_COPY, { boards: boards.value ?? [], groups: groups.value, tray: tray.value });

// Another window changed one of them, or the server put the changes of two devices together.
own('canvasboard:', {
  changes,
  as: (id) => `board:${id}`,
  apply: (id, v) => {
    if (!v) return boardOf(id) && takeBoard(id);
    const now = new Date().toISOString();
    const b = { id, name: '', groupId: null, tagId: null, locked: false, cover: '', words: '', createdAt: now, changedAt: now, ...boardOf(id), ...(v as Partial<Board>) };
    boards.set([...(boards.value ?? []).filter((x) => x.id !== id), b]);
    keepCopy();
  },
});
own('canvasgroup:', {
  changes,
  as: (id) => `group:${id}`,
  apply: (id, v) => {
    groups.set([...groups.value.filter((g) => g.id !== id), ...(v ? [{ ...(v as Group), id }] : [])].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)));
    keepCopy();
  },
});
own('canvastray:', {
  changes,
  as: (id) => `tray:${id}`,
  apply: (id, v) => {
    const was = tray.value.find((t) => t.id === id);
    setTray([...tray.value.filter((t) => t.id !== id), ...(v ? [{ at: new Date().toISOString(), ...was, ...(v as object), id } as TrayItem] : [])]);
    keepCopy();
  },
});
// Another window saved something on a canvas.
onWindows('canvas', (id) => void (session.value?.id === id && lookForNews()));

interface ListOut {
  boards: Board[];
  groups: Group[];
  tray: TrayItem[];
}

/** The server's things, but the ones that changed here since they were asked for. */
function merge<T extends { id: string }>(kind: string, here: readonly T[], there: readonly T[], asked: number): T[] {
  const mine = (id: string) => changes.newer(`${kind}:${id}`, asked);
  return [...there.filter((x) => !mine(x.id)), ...here.filter((x) => mine(x.id))];
}

let reading: Promise<void> | null = null;

/** Read the canvases: the copy of the device first (once), then the server. */
export function readList(): Promise<void> {
  return (reading ??= (async () => {
    try {
      if (!copied) {
        copied = true;
        const [copy] = await Promise.all([copyGet<{ boards: Board[]; groups: Group[]; tray?: TrayItem[] }>(LIST_COPY), ready]);
        if (copy && !boards.value) {
          groups.set(copy.groups);
          if (!tray.value.length) setTray(copy.tray ?? []);
          boards.set(copy.boards);
        }
      }
      const asked = performance.now();
      const out = await call<ListOut>('/api/canvas');
      groups.set(merge('group', groups.value, out.groups, asked).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)));
      const here = boards.value ?? [];
      const all = merge('board', here, out.boards, asked);
      // Deleted on another device, but changed here since: the save brings it back.
      for (const b of here) if (waiting.has(b.id) && !all.some((x) => x.id === b.id)) all.push(b);
      boards.set(all);
      setTray(merge('tray', tray.value, out.tray, asked));
      keepCopy();
      // Locked (on another device): nothing of it stays here.
      for (const b of all) if (b.locked) forgetItems(b.id);
      // Another device set the first PIN and locked a canvas.
      if (lock.state.value.known && !lock.state.value.pin && all.some((b) => b.locked)) await readState();
      const s = session.value;
      if (s && !boardOf(s.id)) goneElsewhere(s.id, nameOf(here.find((b) => b.id === s.id)));
      else if (s && !canOpen(boardOf(s.id))) session.set(null);
    } finally {
      reading = null;
    }
  })());
}

const setTray = (items: TrayItem[]) => tray.set(items.sort((a, b) => (a.at < b.at ? 1 : -1)));

const boardBody = (b: Board) => ({ name: b.name, groupId: b.groupId, tagId: b.tagId });
/** `before`: how it was, when it was there: only what differs is sent as changed. */
function saveBoard(b: Board, before: Board | null = null): Promise<boolean> {
  return queue(`canvasboard:${b.id}`, { path: `/api/canvas/boards/${b.id}`, body: boardBody(b), before: before && boardBody(before) }, changes.begin(`board:${b.id}`));
}

/** A canvas as it was or became: on the page and at the server. */
function putBoard(b: Board): void {
  const all = boards.value ?? [];
  const was = boardOf(b.id) ?? null;
  boards.set(all.some((x) => x.id === b.id) ? all.map((x) => (x.id === b.id ? { ...x, name: b.name, groupId: b.groupId, tagId: b.tagId } : x)) : [...all, b]);
  keepCopy();
  void saveBoard(b, was);
}

/** Canvases that were made in this window and have nothing done on them yet: only so long can Undo
 *  take the whole canvas away (what takes that step off, by canvas). */
const untouched = new Map<string, () => void>();

export function newBoard(name: string, groupId: string | null, tagId: string | null): string {
  const now = new Date().toISOString();
  const b: Board = { id: newId(), name: name.trim(), groupId, tagId, locked: false, cover: '', words: '', createdAt: now, changedAt: now };
  putBoard(b);
  fresh.add(b.id);
  untouched.set(
    b.id,
    remember(
      'new canvas',
      () => dropBoard(b.id),
      () => putBoard(b),
      false,
      (back) => (back ? canRun(b.id) : 'yes'),
    ),
  );
  return b.id;
}

/** Its name, group or tag. A step of Undo. */
export function changeBoard(id: string, change: Partial<Pick<Board, 'name' | 'groupId' | 'tagId'>>): void {
  const b = boardOf(id);
  if (!b) return;
  const was = { name: b.name, groupId: b.groupId, tagId: b.tagId };
  const next = { ...was, ...change };
  if (next.name === was.name && next.groupId === was.groupId && next.tagId === was.tagId) return;
  const to = (v: typeof was) => () => {
    const cur = boardOf(id);
    if (cur) putBoard({ ...cur, ...v });
  };
  to(next)();
  remember(change.name !== undefined ? 'rename' : change.groupId !== undefined ? 'move canvas' : 'tag', to(was), to(next));
}

/** The lock of a canvas on or off. Off, or on without a PIN yet, asks for one first. */
export function setLocked(b: Board, on: boolean): void {
  if (on && !lock.state.value.pin) {
    // The PIN first; once there is one, the canvas is locked with it.
    lock.flow.set({ kind: 'set' });
    const off = lock.state.subscribe(() => {
      if (!lock.state.value.pin) return;
      stop();
      setLocked(b, true);
    });
    const offFlow = lock.flow.subscribe(() => {
      if (!lock.flow.value) window.setTimeout(stop, 0);
    });
    const stop = () => {
      off();
      offFlow();
    };
    return;
  }
  const send = async (pin?: string): Promise<PinAnswer> => {
    try {
      // What waits goes first: a locked canvas takes nothing without the key.
      if (on) {
        await save(b.id);
        forgetItems(b.id);
      }
      const out = await lock.ask<Board>(`/boards/${b.id}`, lock.send({ locked: on, pin }, 'PUT'));
      boards.set((boards.value ?? []).map((x) => (x.id === b.id ? { ...x, locked: out.locked, cover: out.cover, words: out.words } : x)));
      keepCopy();
      // Locked from the page of the canvases, or while the lock is closed: it closes here too.
      if (on && session.value?.id === b.id && !lock.state.value.open) session.set(null);
      return { ok: true };
    } catch (err) {
      return lock.pinAnswer(err);
    }
  };
  const said = on ? `${nameOf(b)} is locked now.` : `${nameOf(b)} has no lock any more.`;
  if (on || lock.state.value.open)
    void send().then((out) => {
      if (out.ok) toast(said);
      else toast(out.text ?? 'That did not work.', true);
    });
  else lock.withPin('Take the lock away', send, said);
}

function goneElsewhere(id: string, name: string): void {
  toast(`${name} was deleted on another device.`, true);
  takeBoard(id);
}

/** Gone from the page; the server is told by who calls it. */
function takeBoard(id: string): void {
  boards.set((boards.value ?? []).filter((b) => b.id !== id));
  keepCopy();
  if (view.value.open === id) closeBoard();
}

function dropBoard(id: string): void {
  void save(id);
  // The door as it is now: a locked canvas that is open closes its lock as it goes.
  const done = changes.begin(`board:${id}`);
  if (boardOf(id)?.locked) {
    const door = lock.door();
    void viaDoor(track(`canvasboard:${id}`, () => door.ask(`/boards/${id}/delete`, lock.send({})), done));
  } else void queue(`canvasboard:${id}`, { method: 'DELETE', path: `/api/canvas/boards/${id}` }, done);
  takeBoard(id);
}

/** Delete canvases: a step of Undo. A locked one asks for the PIN while the lock is closed. */
export function deleteBoards(list: Board[]): void {
  const gone = list.map((b) => ({ ...b }));
  const back = () => gone.forEach((b) => putBoard(b));
  const label = gone.length > 1 ? `delete ${gone.length} canvases` : 'delete canvas';
  const step = () =>
    remember(
      label,
      back,
      () => gone.forEach((b) => dropBoard(b.id)),
      true,
      (undo) => (undo ? 'yes' : (gone.map((b) => (canOpen(boardOf(b.id)) ? 'yes' : canRun(b.id))).find((c) => c !== 'yes') ?? 'yes')),
    );
  if (gone.every(canOpen)) {
    gone.forEach((b) => dropBoard(b.id));
    step();
    return;
  }
  lock.withPin(
    gone.length > 1 ? `Delete ${gone.length} canvases` : `Delete ${nameOf(gone[0])}`,
    async (pin) => {
      try {
        for (const b of gone) {
          await lock.ask(`/boards/${b.id}/delete`, lock.send({ pin }));
          takeBoard(b.id);
        }
        step();
        return { ok: true };
      } catch (err) {
        return lock.pinAnswer(err);
      }
    },
    gone.length > 1 ? `${gone.length} canvases deleted.` : 'Canvas deleted.',
  );
}

export function duplicateBoard(b: Board): void {
  const to = newId();
  const copy = async (pin?: string): Promise<PinAnswer> => {
    try {
      await save(b.id);
      const out = await lock.ask<Board>(`/boards/${b.id}/copy`, lock.send({ to, name: `${nameOf(b)} copy`, pin }));
      boards.set([...(boards.value ?? []), out]);
      keepCopy();
      untouched.set(
        to,
        remember(
          'duplicate',
          () => dropBoard(to),
          () => putBoard(out),
          true,
          (undo) => (undo ? canRun(to) : 'yes'),
        ),
      );
      return { ok: true };
    } catch (err) {
      return lock.pinAnswer(err);
    }
  };
  if (canOpen(b)) void copy().then((out) => !out.ok && toast(out.text ?? 'That did not work.', true));
  else lock.withPin(`Duplicate ${nameOf(b)}`, copy);
}

// ---------- groups ----------

function putGroup(g: Group): void {
  const all = groups.value.filter((x) => x.id !== g.id);
  groups.set([...all, g].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)));
  keepCopy();
  void queue(`canvasgroup:${g.id}`, { path: `/api/canvas/groups/${g.id}`, body: { name: g.name, sort: g.sort } }, changes.begin(`group:${g.id}`));
}

function dropGroup(id: string): void {
  groups.set(groups.value.filter((g) => g.id !== id));
  keepCopy();
  void queue(`canvasgroup:${id}`, { method: 'DELETE', path: `/api/canvas/groups/${id}` }, changes.begin(`group:${id}`));
}

/** A new group at the end. Gives its id. */
export function newGroup(name: string): string {
  const g: Group = { id: newId(), name: name.trim(), sort: (groups.value[groups.value.length - 1]?.sort ?? 0) + 1 };
  putGroup(g);
  remember(
    'new group',
    () => dropGroup(g.id),
    () => putGroup(g),
  );
  return g.id;
}

export function renameGroup(g: Group, name: string): void {
  const next = { ...g, name: name.trim() };
  if (!next.name || next.name === g.name) return;
  putGroup(next);
  remember(
    'rename',
    () => putGroup(g),
    () => putGroup(next),
  );
}

/** One place up (-1) or down (1). */
export function moveGroup(g: Group, by: -1 | 1): void {
  const all = groups.value;
  const i = all.findIndex((x) => x.id === g.id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= all.length) return;
  const past = all[j + by];
  const sort = past ? (all[j].sort + past.sort) / 2 : all[j].sort + by;
  const next = { ...g, sort };
  putGroup(next);
  remember(
    'move group',
    () => putGroup(g),
    () => putGroup(next),
  );
}

/** The group goes, its canvases stay (in no group). */
export function deleteGroup(g: Group): void {
  dropGroup(g.id);
  remember(
    'delete group',
    () => putGroup(g),
    () => dropGroup(g.id),
  );
}

// ---------- the tray ----------

function putTray(item: TrayItem): void {
  setTray([...tray.value.filter((t) => t.id !== item.id), item]);
  const { id, at: _at, ...body } = item;
  keepCopy();
  void queue(`canvastray:${id}`, { path: `/api/canvas/tray/${id}`, body }, changes.begin(`tray:${id}`));
}

function dropTray(id: string): void {
  tray.set(tray.value.filter((t) => t.id !== id));
  keepCopy();
  void queue(`canvastray:${id}`, { method: 'DELETE', path: `/api/canvas/tray/${id}` }, changes.begin(`tray:${id}`));
}

// (Omit of a union of three kinds: each on its own.)
type NewTrayItem = TrayItem extends infer T ? (T extends TrayItem ? Omit<T, 'id' | 'device' | 'at'> : never) : never;

/** Into the tray, from this device. */
export function addToTray(items: NewTrayItem[]): void {
  const at = Date.now();
  const made = items.map((item, i) => ({ ...item, id: newId(), device: DEVICE, at: new Date(at + i).toISOString() }) as TrayItem);
  made.forEach(putTray);
  remember(
    made.length > 1 ? `add ${made.length} to the tray` : 'add to the tray',
    () => made.forEach((t) => dropTray(t.id)),
    () => made.forEach(putTray),
  );
}

/** Out of the tray: deleted, or placed on the canvas (then one step with the new thing). */
export function takeFromTray(items: TrayItem[], label = 'delete from the tray'): void {
  if (!items.length) return;
  items.forEach((t) => dropTray(t.id));
  remember(
    label,
    () => items.forEach(putTray),
    () => items.forEach((t) => dropTray(t.id)),
  );
}

/** Something in it came from another device (the phone: "Add to Bento Tray"). */
export const fromElsewhere = (items: TrayItem[]): boolean => items.some((t) => t.device !== DEVICE);

// ---------- the canvas that is open: reading ----------

/** The number of the last save this page knows of each canvas it read. */
const revs = new Map<string, number>();
/** When a save of a thing was done here (performance.now()): an answer that was asked for before
 *  that has it as it was. */
const savedAt = new Map<string, Map<string, number>>();
/** Made on this page and not opened yet: there is nothing to read. */
const fresh = new Set<string>();

/** What is on a canvas, as this device last knew it: it shows at once when the canvas is opened, and
 *  without a connection too. Never of a locked one. */
interface ItemsCopy {
  rev: number;
  items: CanvasElement[];
  at: number;
}
const itemsKey = (id: string) => `canvas:items:${id}`;
/** The server tells what went from a canvas for 30 days: an older copy cannot be brought up to date. */
const COPY_DAYS = 25;
const forgetItems = (id: string): void => {
  copyDelete(itemsKey(id));
  draft(`canvas:${id}`, null);
};
const itemTimers = new Map<string, number>();
function keepItems(s: Session): void {
  if (itemTimers.has(s.id)) return;
  const write = () => {
    itemTimers.delete(s.id);
    if (s.ready.value && boardOf(s.id) && !boardOf(s.id)!.locked) copyPut(itemsKey(s.id), { rev: revs.get(s.id) ?? 0, items: s.store.all(), at: Date.now() } satisfies ItemsCopy);
  };
  itemTimers.set(s.id, window.setTimeout(write, 1000));
}

interface ItemsOut {
  rev: number;
  items: CanvasElement[];
  gone: string[];
}

export function openBoard(id: string): void {
  setView({ open: id });
  void openSession(id);
}

export function closeBoard(): void {
  const s = session.value;
  setView({ open: null });
  if (!s) return;
  void save(s.id);
  session.set(null);
}

/** Make the canvas ready: at once empty, then with what the server has and what waits here. */
export async function openSession(id: string): Promise<void> {
  if (session.value?.id === id) return;
  const b = boardOf(id);
  if (!canOpen(b)) return;
  const s = new Session(id, { changed: (now) => changedOn(id, now), remember: (label, c, alone) => rememberOn(id, label, c, alone) });
  session.set(s);
  if (fresh.delete(id)) return s.ready.set(true);
  const copy = b!.locked ? undefined : (await Promise.all([copyGet<ItemsCopy>(itemsKey(id)), ready]))[0];
  if (session.value !== s) return;
  if (copy) {
    const mine = waiting.get(id);
    const now = new Map<string, Now>(copy.items.map((el) => [el.id, el]));
    for (const [k, el] of mine?.set ?? []) now.set(k, el);
    for (const k of mine?.del ?? []) now.delete(k);
    s.store.apply(now);
    s.ready.set(true);
    if (Date.now() - copy.at < COPY_DAYS * 86_400_000) revs.set(id, copy.rev);
    else revs.delete(id);
  }
  // A new canvas, and what was changed on it, may still be on their way to the server.
  await settled(`canvasboard:${id}`);
  await settled(`canvas:${id}`);
  await readItems(s, revs.has(id) && !!copy);
}

let failedAt = 0;

/** All of a canvas, or (`news`) only what changed at the server since. */
async function readItems(s: Session, news: boolean): Promise<void> {
  const door = lock.door();
  const isLocked = !!boardOf(s.id)?.locked;
  const since = news ? (revs.get(s.id) ?? 0) : 0;
  const asked = performance.now();
  try {
    const out = await door.ask<ItemsOut>(`/boards/${s.id}${since ? `?since=${since}` : ''}`);
    // Closed or locked while it was on its way.
    if (session.value !== s || (isLocked && !door.same())) return;
    const mine = waiting.get(s.id);
    const saved = savedAt.get(s.id);
    const now = new Map<string, Now>();
    /** Something was saved here since the question: this answer may have it as it was. */
    let old = false;
    const newer = (id: string) => {
      if (mine?.set.has(id) || mine?.del.has(id) || s.holds(id)) return true;
      if ((saved?.get(id) ?? -1) < asked) return false;
      return (old = true);
    };
    for (const el of out.items) if (!newer(el.id) && !sameThing(s.store.get(el.id), el)) now.set(el.id, el);
    for (const gone of out.gone) if (!newer(gone) && s.store.get(gone)) now.set(gone, undefined);
    if (old && !s.ready.value) return readItems(s, false);
    // (All of it was read over an old copy: what is not in it went.)
    if (!since) for (const el of s.store.all()) if (!out.items.some((x) => x.id === el.id) && !newer(el.id)) now.set(el.id, undefined);
    // (Else the next look asks from the same place again.)
    if (!old) revs.set(s.id, Math.max(out.rev, news ? since : 0));
    if (!s.ready.value && mine) for (const [k, el] of mine.set) now.set(k, el);
    s.store.apply(now);
    s.ready.set(true);
    keepItems(s);
  } catch (err) {
    if (session.value !== s || (err instanceof ApiError && err.status === 423)) return;
    if (err instanceof ApiError && err.status === 404) {
      const b = boardOf(s.id);
      // Changed here since it was deleted elsewhere: the save brings it back.
      if (waiting.has(s.id)) return void save(s.id);
      // Made while there was no connection: the canvas itself first.
      if (b && changes.newer(`board:${b.id}`, asked)) {
        if ((await saveBoard(b)) && session.value === s) await readItems(s, news);
        return;
      }
      return goneElsewhere(s.id, nameOf(b));
    }
    if (!s.ready.value && Date.now() - failedAt > 20_000) {
      failedAt = Date.now();
      toast('The canvas could not be read: no connection.', true);
    }
  }
}

/** Every 20 seconds while a canvas shows, and when the window comes back: the tray, and what
 *  another device changed on the canvas. */
export async function lookForNews(): Promise<void> {
  const s = session.value;
  const asked = performance.now();
  try {
    const out = await call<{ tray: TrayItem[]; rev: number | null }>(`/api/canvas/tray${s ? `?board=${s.id}` : ''}`);
    setTray(merge('tray', tray.value, out.tray, asked));
    if (!s || session.value !== s) return;
    if (!s.ready.value) await readItems(s, false);
    else if (out.rev !== null) {
      if (out.rev > (revs.get(s.id) ?? 0)) await readItems(s, true);
    } else if (!waiting.has(s.id) && !changes.newer(`board:${s.id}`, asked)) goneElsewhere(s.id, nameOf(boardOf(s.id)));
  } catch {
    /* no connection: the next time */
  }
}

// ---------- saving ----------

/** What changed on a canvas and is not at the server yet: also what failed, and what a closed
 *  door did not take (it is saved after the next PIN). */
const waiting = new Map<string, { set: Map<string, CanvasElement>; del: Set<string>; at: Map<string, number> }>();
/** What waits is kept on this device too, but not of a locked canvas. */
function keepWaiting(id: string): void {
  const w = waiting.get(id);
  if (!w) draft(`canvas:${id}`, null);
  else if (boardOf(id) && !boardOf(id)!.locked) draft(`canvas:${id}`, { set: [...w.set.values()], del: [...w.del], at: [...w.at] });
}
// What was left from before a restart goes on from here.
void ready.then(async () => {
  const left = draftsOf<{ set: CanvasElement[]; del: string[]; at: [string, number][] }>('canvas:');
  if (!left.length) return;
  for (const [id, d] of left) if (!waiting.has(id)) waiting.set(id, { set: new Map(d.set.map((el) => [el.id, el])), del: new Set(d.del), at: new Map(d.at) });
  await readList().catch(() => undefined);
  for (const [id] of left) void save(id);
});
onBack(() => void lookForNews());
const timers = new Map<string, number>();
const SAVE_MS = 600;
/** A save goes in parts of about this many characters (the server takes 1,8 million). */
const PART = 700_000;

function changedOn(id: string, now: ReadonlyMap<string, Now>): void {
  untouched.get(id)?.();
  untouched.delete(id);
  const w = waiting.get(id) ?? { set: new Map(), del: new Set(), at: new Map() };
  waiting.set(id, w);
  for (const [k, el] of now) {
    w.at.set(k, Date.now());
    if (el) {
      w.set.set(k, el);
      w.del.delete(k);
    } else {
      w.set.delete(k);
      w.del.add(k);
    }
  }
  holdSave(`canvas:${id}`, true);
  if (!timers.has(id))
    timers.set(
      id,
      window.setTimeout(() => void save(id), SAVE_MS),
    );
}

/** The server says a canvas is locked that was open here: another device locked it, or the door
 *  ended. What waits is saved after the PIN; until then the save dot says it is not. */
async function heardLocked(): Promise<void> {
  await readState().catch(() => undefined);
  await readList().catch(() => undefined);
}

/** What the card of a canvas draws, and its words, when it changed while it was not open (Undo). */
async function redraw(id: string, door: ReturnType<typeof lock.door>): Promise<object> {
  const out = await door.ask<ItemsOut>(`/boards/${id}`);
  const all = new CanvasStore();
  all.apply(new Map(out.items.map((el) => [el.id, el])));
  const cover = drawnOf(all.all());
  await door.ask(`/boards/${id}/items`, lock.send({ set: [], del: [], ...cover }, 'PUT'));
  return cover;
}
const drawnOf = (all: CanvasElement[]) => ({ cover: JSON.stringify(coverOf(all)), words: wordsOf(all) });

/** Save now what waits of a canvas. */
export function save(id: string): Promise<boolean> {
  window.clearTimeout(timers.get(id));
  timers.delete(id);
  if (!waiting.has(id)) {
    holdSave(`canvas:${id}`, false);
    return settled(`canvas:${id}`);
  }
  // The door and the canvas as they are now: a lock that closes right after this, or a canvas that
  // is left, still lets this save through.
  const door = lock.door();
  const from = session.value?.id === id ? session.value : null;
  const patchBoard = (p: Partial<Board>) => boards.set((boards.value ?? []).map((b) => (b.id === id ? { ...b, ...p } : b)));
  keepWaiting(id);
  if (from) keepItems(from);
  const job = track(`canvas:${id}`, async () => {
    await settled(`canvasboard:${id}`);
    let sentBoard = false;
    let drawn = true;
    while (waiting.has(id)) {
      const w = waiting.get(id)!;
      const set: CanvasElement[] = [];
      let size = 0;
      for (const el of w.set.values()) {
        size += JSON.stringify(el).length;
        if (set.length && (size > PART || set.length >= 2000)) break;
        set.push(el);
      }
      const del = [...w.del].slice(0, 5000);
      // What its card draws, and its words: from all of it as it is now.
      const live = session.value?.id === id ? session.value : from;
      drawn = !!live?.ready.value;
      const cover = drawn ? drawnOf(live!.store.all()) : {};
      try {
        const asked = performance.now();
        // (A picture that is still on its way goes first: a canvas never points to one that is not there.)
        for (const el of set) if (el.type === 'image' && !(await sent(`media:${el.asset}`))) throw new ApiError(0, 'Bento cannot be reached');
        const ages = Object.fromEntries([...set.map((el) => el.id), ...del].map((k) => [k, Date.now() - (w.at.get(k) ?? Date.now())]));
        const out = await door.ask<{ rev: number; deleted?: boolean }>(`/boards/${id}/items`, lock.send({ set, del, ages, ...cover }, 'PUT'));
        // Another device saved in between: its changes are read by the next look for news.
        if (out.rev === (revs.get(id) ?? 0) + 1) revs.set(id, out.rev);
        // Another device deleted it before this change: the change wins, it stays.
        const b = boardOf(id);
        if (out.deleted && b && !changes.newer(`board:${id}`, asked)) {
          toast(`${nameOf(b)} was deleted on another device. It is back, with your changes.`);
          void saveBoard(b);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 423) void heardLocked();
        if (err instanceof ApiError && err.status === 404) {
          const b = boardOf(id);
          // The canvas is gone here too: nothing to keep.
          if (!b) {
            waiting.delete(id);
            return;
          }
          // Made while there was no connection: the canvas itself first.
          if (!sentBoard) {
            sentBoard = true;
            if (await saveBoard(b)) continue;
          }
        }
        throw err;
      }
      // (A thing that changed again meanwhile is another object now: it still waits.)
      const at = savedAt.get(id) ?? new Map<string, number>();
      savedAt.set(id, at);
      for (const el of set) {
        at.set(el.id, performance.now());
        if (w.set.get(el.id) === el) w.set.delete(el.id);
      }
      for (const k of del) {
        at.set(k, performance.now());
        w.del.delete(k);
      }
      if (!w.set.size && !w.del.size) waiting.delete(id);
      keepWaiting(id);
      tellWindows('canvas', id);
      if (session.value?.id === id) keepItems(session.value);
      patchBoard({ changedAt: new Date().toISOString(), ...(boardOf(id)?.locked ? {} : cover) });
    }
    if (!drawn && boardOf(id)) {
      const cover = await redraw(id, door).catch(() => ({}));
      if (!boardOf(id)?.locked) patchBoard(cover);
    }
    keepCopy();
  });
  holdSave(`canvas:${id}`, false);
  return viaDoor(job);
}

// Before the window closes, an update, or the app that goes away.
beforeLeave.add(() => [...waiting.keys()].forEach((id) => void save(id)));

// ---------- undo ----------

function rememberOn(id: string, label: string, c: Changed, alone: boolean): void {
  remember(
    label,
    () => putBack(id, c, true),
    () => putBack(id, c, false),
    alone,
    () => canRun(id),
    stepsOf(id),
  );
}

/** Things of a canvas as they were (Undo) or became (Redo), also of one that is not open. */
function putBack(id: string, c: Changed, back: boolean): void {
  const s = session.value;
  if (s?.id !== id || !s.ready.value) return changedOn(id, new Map([...c].map(([k, v]) => [k, back ? v.was : v.now])));
  const to = new Map<string, Now>();
  for (const [k, { was, now }] of c) {
    const cur = s.store.get(k);
    const next = back ? stepped(cur, now, was) : stepped(cur, was, now);
    if (!sameThing(cur, next)) to.set(k, next);
  }
  if (s.animate) s.animate(() => s.put(to));
  else s.put(to);
}

/** A picture that was ready only after its canvas was left. */
export function addLate(id: string, el: CanvasElement): void {
  if (!boardOf(id)) return;
  const now = new Map<string, Now>([[el.id, el]]);
  const s = session.value;
  if (s?.id === id && s.ready.value) s.put(now);
  else changedOn(id, now);
  rememberOn(id, 'new picture', new Map([[el.id, { was: undefined, now: el }]]), true);
}

// ---------- tags ----------

// A deleted tag: the server moves its canvases to the tag above; here the same.
tagHolder({
  has: (ids) => (boards.value ?? []).some((b) => !!b.tagId && ids.has(b.tagId)),
  moved: (id, to) => {
    if (boards.value?.some((b) => b.tagId === id)) boards.set(boards.value.map((b) => (b.tagId === id ? { ...b, tagId: to } : b)));
    if (view.value.filter === id) setView({ filter: to });
  },
});
