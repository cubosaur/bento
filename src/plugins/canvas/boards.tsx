import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import type { Choice } from '../../components/ItemMenus';
import { Dialog } from '../../components/Panels';
import { tagPath } from '../../components/TagPicker';
import { ask } from '../../lib/plugins';
import { Signal, useSignal } from '../../lib/signal';
import type { TagTree } from '../../lib/tags';
import { undoChoice } from '../../lib/undo';
import { canOpen, changeBoard, deleteBoards, duplicateBoard, groups, newGroup, openBoard, setLocked, type Board } from './store';

/* What can be done with a canvas, the same from its card and from its name in the head. */

/** The name of a canvas or a group while it is changed: Enter or a click elsewhere keeps it. */
export function NameField({ value, label, empty, max = 120, onDone }: { value: string; label: string; empty?: boolean; max?: number; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const end = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    const name = text.trim();
    onDone(keep && (name || empty) && name !== value ? name : null);
  };
  return (
    <span className="name-field cv-name-field">
      <input
        autoFocus
        value={text}
        maxLength={max}
        aria-label={label}
        enterKeyHint="done"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => end(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') end(true);
          else if (e.key === 'Escape') end(false);
        }}
      />
    </span>
  );
}

/** The longest name of a group (the server takes no longer one). */
export const GROUP_MAX = 60;

/** Canvases that go into a group that has no name yet: the dialog asks for it. */
export const groupAsk = new Signal<Board[] | null>(null);

export function NewGroupDialog() {
  const list = useSignal(groupAsk);
  const [name, setName] = useState('');
  useEffect(() => setName(''), [list]);
  if (!list) return null;
  const close = () => groupAsk.set(null);
  const make = () => {
    if (!name.trim()) return;
    const id = newGroup(name);
    list.forEach((b) => changeBoard(b.id, { groupId: id }));
    close();
  };
  return (
    <Dialog title="New group" onClose={close}>
      <input className="field" autoFocus value={name} maxLength={GROUP_MAX} placeholder="Name" aria-label="Name of the group" enterKeyHint="done" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && make()} />
      <div className="actions">
        <button className="btn" onClick={close}>
          Cancel
        </button>
        <button className="btn primary" disabled={!name.trim()} onClick={make}>
          Create
        </button>
      </div>
    </Dialog>
  );
}

/** The menu of canvases (several picked: the choices are for all of them). `page`: from the page
 *  of the canvases, where they can be opened. */
export function boardChoices(list: Board[], tags: TagTree, { page, onRename }: { page: boolean; onRename: () => void }): (Choice | false | null)[] {
  const one = list.length === 1 ? list[0] : null;
  const check = <Icon name="check" size={14} />;
  const sameTag = list.every((b) => b.tagId === list[0].tagId);
  const sameGroup = list.every((b) => b.groupId === list[0].groupId);
  const inGroup = groups.value.find((g) => g.id === list[0].groupId);
  const allLocked = list.every((b) => b.locked);
  const tag = sameTag ? tags.get(list[0].tagId) : undefined;
  return [
    undoChoice(),
    'sep',
    page && !!one && { icon: 'expand', label: 'Open', onPick: () => openBoard(one.id) },
    !!one && { icon: 'pen', label: 'Rename', onPick: onRename },
    !!ask('tags') && { icon: 'tag', label: 'Tag', key: tag ? tagPath(tags, tag.id) : undefined, tags: { current: tag?.id ?? null, onPick: (tagId) => list.forEach((b) => changeBoard(b.id, { tagId })) } },
    {
      icon: 'folder',
      label: 'Group',
      key: sameGroup ? inGroup?.name : undefined,
      sub: [
        ...groups.value.map((g): Choice => ({ icon: 'folder', label: g.name, key: sameGroup && inGroup === g ? check : undefined, onPick: () => list.forEach((b) => changeBoard(b.id, { groupId: g.id })) })),
        ...(groups.value.length ? (['sep'] as Choice[]) : []),
        { icon: 'plus', label: 'New group', onPick: () => groupAsk.set(list) },
        ...(list.some((b) => b.groupId) ? ([{ icon: 'close', label: 'No group', onPick: () => list.forEach((b) => changeBoard(b.id, { groupId: null })) }] as Choice[]) : []),
      ],
    },
    'sep',
    !!one && { icon: allLocked ? 'unlock' : 'lock', label: allLocked ? 'Take the lock away' : 'Lock with the PIN', onPick: () => setLocked(one, !allLocked) },
    !!one && { icon: 'copy', label: 'Duplicate', onPick: () => duplicateBoard(one) },
    'sep',
    { icon: 'trash', label: 'Delete', danger: true, onPick: () => deleteBoards(list) },
  ];
}

/** The lock next to the name of a canvas: closed, or open while its PIN was given. */
export function BoardLock({ board, size = 14 }: { board: Board; size?: number }) {
  if (!board.locked) return null;
  return (
    <span className="cv-lock" role="img" aria-label={canOpen(board) ? 'Has a lock, open now' : 'Locked'}>
      <Icon name={canOpen(board) ? 'unlock' : 'lock'} size={size} />
    </span>
  );
}
