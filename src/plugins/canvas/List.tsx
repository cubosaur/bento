import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { DraftField } from '../../components/DraftField';
import { Icon } from '../../components/Icon';
import { RowMenu, type Choice } from '../../components/ItemMenus';
import { TagChip, tagPath, tagVar } from '../../components/TagPicker';
import { useMenuAt } from '../../lib/app';
import { fromIso, monthName, toIso, todayIso } from '../../lib/dates';
import { usePicked } from '../../lib/marquee';
import { useSignal } from '../../lib/signal';
import { useTags, useTagsOn } from '../../lib/tags';
import { undoChoice } from '../../lib/undo';
import { inPage } from '../../lib/zoom';
import { BoardLock, boardChoices, GROUP_MAX, NameField } from './boards';
import { Cover } from './Cover';
import { setView, view, type Arrange } from './prefs';
import { boards, canOpen, changeBoard, deleteBoards, deleteGroup, groups, lock, moveGroup, nameOf, newBoard, newGroup, openBoard, renameGroup, type Board, type Group } from './store';

/* The page of the canvases: a card for each with what is on it, in
 * groups, by tag or by the last change; a search over names and words, and a filter by tag. */

/** Where a section of the page comes from: a group, a tag, or neither. */
interface Section {
  key: string;
  title: string | null;
  group?: Group;
  boards: Board[];
}

/** "14:05" today, else "8 Dec", with the year of another year. */
function whenOf(iso: string): string {
  const d = new Date(iso);
  const day = toIso(d);
  if (day === todayIso()) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const year = d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${fromIso(day).getDate()} ${monthName(day).slice(0, 3)}${year}`;
}

/** The line of a canvas with the first word that was looked for. */
function lineWith(words: string, first: string): string {
  const line = words.split('\n').find((l) => l.toLowerCase().includes(first)) ?? '';
  const at = line.toLowerCase().indexOf(first);
  return `${at > 24 ? '… ' : ''}${line.slice(Math.max(0, at - 24), at + 80)}`;
}

/** Something new is typed: a canvas (in this group), or a group. */
type Draft = { kind: 'board'; group: string | null } | { kind: 'group'; n: number };

export function CanvasList() {
  const all = useSignal(boards);
  const allGroups = useSignal(groups);
  const v = useSignal(view);
  const tags = useTags();
  const tagsOn = useTagsOn();
  useSignal(lock.state);
  const [find, setFind] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const menu = useMenuAt();
  /** What the menu is for: a canvas or a group. */
  const menuFor = useRef<{ board?: string; group?: string }>({});
  const arrange: Arrange = v.arrange === 'tag' && !tagsOn ? 'recent' : v.arrange;
  const filter = tagsOn && tags.get(v.filter) ? v.filter : null;

  const asked = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => {
    const inside = filter ? tags.under(filter) : null;
    const groupName = new Map(allGroups.map((g) => [g.id, g.name]));
    return [...(all ?? [])]
      .filter((b) => {
        if (inside && !(b.tagId && inside.has(tags.get(b.tagId)?.id ?? ''))) return false;
        if (!asked.length) return true;
        const said = `${b.name}\n${groupName.get(b.groupId ?? '') ?? ''}\n${b.tagId && tags.get(b.tagId) ? tagPath(tags, b.tagId) : ''}\n${b.words}`.toLowerCase();
        return asked.every((w) => said.includes(w));
      })
      .sort((a, b) => (a.changedAt < b.changedAt ? 1 : -1));
  }, [all, allGroups, tags, filter, asked.join(' ')]);
  const narrowed = !!filter || asked.length > 0;

  const sections: Section[] = [];
  if (arrange === 'recent') sections.push({ key: 'all', title: null, boards: shown });
  else if (arrange === 'tag') {
    const order = new Map(tags.flat().map((t, i) => [t.tag.id, i]));
    const by = new Map<string | null, Board[]>();
    for (const b of shown) {
      const id = tags.get(b.tagId)?.id ?? null;
      by.set(id, [...(by.get(id) ?? []), b]);
    }
    for (const [id, list] of [...by].sort((a, b) => (order.get(a[0] ?? '') ?? 1e9) - (order.get(b[0] ?? '') ?? 1e9))) sections.push({ key: id ?? 'none', title: id ? tagPath(tags, id) : by.size > 1 ? 'No tag' : null, boards: list });
  } else {
    for (const g of allGroups) {
      const list = shown.filter((b) => b.groupId === g.id);
      if (list.length || !narrowed) sections.push({ key: g.id, title: g.name, group: g, boards: list });
    }
    const rest = shown.filter((b) => !allGroups.some((g) => g.id === b.groupId));
    if (rest.length || !sections.length) sections.push({ key: 'none', title: sections.length ? 'No group' : null, boards: rest });
  }

  const order = sections.flatMap((s) => s.boards);
  const sel = usePicked({ rows: '.cv-card[data-board]', key: 'board', all: order.map((b) => b.id), onDelete: (ids) => deleteBoards(order.filter((b) => ids.includes(b.id))) });

  // ---------- a card dragged onto another group ----------

  const [drag, setDrag] = useState<{ ids: string[]; x: number; y: number; over: string | null } | null>(null);
  const dragged = useRef(false);
  const startDrag = (e: ReactPointerEvent<HTMLElement>, b: Board) => {
    dragged.current = false;
    if (arrange !== 'group' || !allGroups.length || e.button !== 0 || e.pointerType === 'touch' || e.ctrlKey || e.shiftKey || e.metaKey || renaming) return;
    const { clientX: x0, clientY: y0, pointerId } = e;
    const ids = sel.group(b.id);
    const page = e.currentTarget.closest<HTMLElement>('.listv')!;
    let at: { x: number; y: number; over: string | null } | null = null;
    let frame = 0;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (ev.buttons === 0) return end(false);
      if (!at && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!at) document.body.classList.add('dragging-card');
      dragged.current = true;
      find(ev.clientX, ev.clientY);
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    const find = (x: number, y: number) => {
      const over = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-section]')?.dataset.section ?? null;
      at = { x, y, over };
      setDrag({ ids, ...at });
    };
    const scroll = () => {
      frame = 0;
      if (!at) return;
      const s = page.getBoundingClientRect();
      const by = at.y < s.top + 40 ? -10 : at.y > s.bottom - 40 ? 10 : 0;
      const was = page.scrollTop;
      page.scrollTop += by;
      if (!by || page.scrollTop === was) return;
      find(at.x, at.y);
      frame = requestAnimationFrame(scroll);
    };
    const end = (keep: boolean) => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', off);
      window.removeEventListener('blur', off);
      window.removeEventListener('keydown', key, true);
      document.body.classList.remove('dragging-card');
      setDrag(null);
      if (keep && at?.over) ids.forEach((id) => changeBoard(id, { groupId: at!.over === 'none' ? null : at!.over }));
    };
    const up = (ev: PointerEvent) => ev.pointerId === pointerId && end(true);
    const off = () => end(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !at) return;
      ev.stopPropagation();
      end(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', off);
    window.addEventListener('blur', off);
    window.addEventListener('keydown', key, true);
  };

  // ---------- the parts ----------

  /** The name of a new canvas; once it has one, it opens. It takes the tag of the filter. */
  const boardDraft = (group: string | null) => (
    <div className="cv-new panel">
      <Icon name="shapes" size={18} />
      <DraftField
        placeholder="Name of the canvas"
        label="Name of the new canvas"
        max={120}
        onAdd={(name, stay) => {
          const id = newBoard(name, group, filter);
          // (A click elsewhere keeps it too, but goes where it was meant to go.)
          if (stay) openBoard(id);
          return true;
        }}
        onClose={() => setDraft(null)}
      />
    </div>
  );

  const card = (b: Board, i: number) => {
    const open = canOpen(b);
    const tag = tags.get(b.tagId);
    const found = asked.length && b.words && !asked.every((w) => b.name.toLowerCase().includes(w)) ? lineWith(b.words, asked.find((w) => b.words.toLowerCase().includes(w)) ?? '') : '';
    return (
      <div
        key={b.id}
        data-board={b.id}
        role="button"
        tabIndex={0}
        aria-label={`${nameOf(b)}${b.locked ? ', has a lock' : ''}`}
        className={`cv-card panel${tag ? ' tagged' : ''}${sel.has(b.id) ? ' picked' : ''}${drag?.ids.includes(b.id) ? ' lifted' : ''}`}
        style={{ ...tagVar(tags, b.tagId), '--i': Math.min(i, 14) } as React.CSSProperties}
        {...menu.bind}
        onContextMenu={(e) => {
          menuFor.current = { board: b.id };
          menu.bind.onContextMenu(e);
        }}
        onPointerDown={(e) => {
          menuFor.current = { board: b.id };
          menu.bind.onPointerDown(e);
          startDrag(e, b);
        }}
        onMouseDown={sel.hold}
        onClickCapture={(e) => {
          if (!sel.click(e, b.id)) menu.bind.onClickCapture(e);
        }}
        onClick={() => {
          if (!dragged.current && renaming !== b.id) openBoard(b.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === e.currentTarget) openBoard(b.id);
        }}
      >
        {b.locked ? (
          <div className="cv-cover shut">
            <Icon name={open ? 'unlock' : 'lock'} size={26} />
          </div>
        ) : (
          <Cover raw={b.cover} />
        )}
        <div className="cv-foot">
          <span className="cv-foot-name">
            {renaming === b.id ? (
              <NameField
                value={b.name}
                label="Name of the canvas"
                empty
                onDone={(name) => {
                  setRenaming(null);
                  if (name !== null) changeBoard(b.id, { name });
                }}
              />
            ) : (
              <b className={b.name ? '' : 'dim'}>{nameOf(b)}</b>
            )}
            <BoardLock board={b} />
          </span>
          <span className="cv-foot-more">
            <span>{found || (tag && arrange !== 'tag' ? tagPath(tags, tag.id) : '')}</span>
            <time>{whenOf(b.changedAt)}</time>
          </span>
        </div>
      </div>
    );
  };

  /** The heading of a group: a click changes its name, a right click has the rest. */
  const heading = (s: Section) =>
    s.group && renaming === s.group.id ? (
      <h3 className="month-h">
        <NameField
          value={s.group.name}
          label="Name of the group"
          max={GROUP_MAX}
          onDone={(name) => {
            setRenaming(null);
            if (name) renameGroup(s.group!, name);
          }}
        />
      </h3>
    ) : (
      <h3
        className={`month-h${s.group ? ' cv-group-h' : ''}`}
        {...(s.group
          ? {
              ...menu.bind,
              onContextMenu: (e: React.MouseEvent) => {
                menuFor.current = { group: s.group!.id };
                menu.bind.onContextMenu(e);
              },
              onPointerDown: (e: ReactPointerEvent) => {
                menuFor.current = { group: s.group!.id };
                menu.bind.onPointerDown(e);
              },
              onClick: () => setRenaming(s.group!.id),
            }
          : {})}
      >
        {s.title}
        <small>{s.boards.length}</small>
      </h3>
    );

  const board = menu.at && menuFor.current.board ? all?.find((b) => b.id === menuFor.current.board) : undefined;
  const group = menu.at && menuFor.current.group ? allGroups.find((g) => g.id === menuFor.current.group) : undefined;
  const picked = board ? sel.group(board.id).flatMap((id) => all?.find((b) => b.id === id) ?? []) : [];

  return (
    <div className="listv cv-list" onPointerDown={sel.frame}>
      <div className="listv-in">
        <div className="listv-head">
          {draft?.kind === 'board' && !draft.group ? (
            boardDraft(null)
          ) : (
            <button className="new-card" onClick={() => setDraft({ kind: 'board', group: null })}>
              <Icon name="plus" size={20} />
              <span>New canvas</span>
            </button>
          )}
        </div>
        {!!all?.length && (
          <div className="listv-tools">
            <span className="cv-find">
              <Icon name="search" size={15} />
              <input className="field" value={find} placeholder="Search" aria-label="Search the canvases" enterKeyHint="search" onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (find ? setFind('') : e.currentTarget.blur())} />
              {find && (
                <button className="icon-btn" aria-label="Clear the search" title="Clear the search" onClick={() => setFind('')}>
                  <Icon name="close" size={13} />
                </button>
              )}
            </span>
            <TagChip tagId={filter} onPick={(id) => setView({ filter: id })} placeholder="Filter by tag" clearLabel="Clear filter" />
            {filter && (
              <button className="btn" onClick={() => setView({ filter: null })}>
                <Icon name="close" size={13} />
                Clear filter
              </button>
            )}
            <span className="grow" />
            <div className="seg small" role="group" aria-label="Arrange the canvases">
              {(
                [
                  ['group', 'Group'],
                  ['tag', 'Tag'],
                  ['recent', 'Recent'],
                ] as const
              ).map(([id, word]) =>
                id === 'tag' && !tagsOn ? null : (
                  <button key={id} className={arrange === id ? 'active' : ''} aria-pressed={arrange === id} onClick={() => setView({ arrange: id })}>
                    {word}
                  </button>
                ),
              )}
            </div>
          </div>
        )}
        {narrowed && !shown.length && (
          <div className="empty-state panel">
            <p>{asked.length ? 'Nothing found.' : 'No canvases with this tag.'}</p>
          </div>
        )}
        {sections.map((s) => (
          <section key={s.key} className={`cv-section${drag && drag.over === s.key ? ' over' : ''}`} data-section={arrange === 'group' ? s.key : undefined}>
            {s.title !== null && heading(s)}
            <div className="cv-grid">
              {draft?.kind === 'board' && s.group && draft.group === s.group.id && boardDraft(s.group.id)}
              {s.boards.map(card)}
              {s.group && !s.boards.length && !(draft?.kind === 'board' && draft.group === s.group.id) && (
                <button className="new-card cv-low" onClick={() => setDraft({ kind: 'board', group: s.group!.id })}>
                  <Icon name="plus" size={16} />
                  <span>New canvas</span>
                </button>
              )}
            </div>
          </section>
        ))}
        {arrange === 'group' && !narrowed && !!all?.length && (
          <div className="cv-section">
            {draft?.kind === 'group' ? (
              <div className="cv-new low panel">
                <Icon name="folder" size={16} />
                <DraftField
                  key={draft.n}
                  placeholder="Name of the group"
                  label="Name of the new group"
                  max={GROUP_MAX}
                  onAdd={(name, stay) => {
                    newGroup(name);
                    if (stay) setDraft({ kind: 'group', n: draft.n + 1 });
                    return true;
                  }}
                  onClose={() => setDraft(null)}
                />
              </div>
            ) : (
              <button className="new-card cv-low" onClick={() => setDraft({ kind: 'group', n: 0 })}>
                <Icon name="plus" size={16} />
                <span>New group</span>
              </button>
            )}
          </div>
        )}
      </div>
      {drag && (
        <div className="cv-drag panel" style={{ left: inPage(drag.x) + 12, top: inPage(drag.y) + 12 }}>
          {drag.ids.length > 1 ? `${drag.ids.length} canvases` : nameOf(all?.find((b) => b.id === drag.ids[0]))}
        </div>
      )}
      {menu.at && board && <RowMenu at={menu.at} width={236} title={picked.length > 1 ? `${picked.length} canvases` : undefined} onClose={menu.close} choices={boardChoices(picked, tags, { page: true, onRename: () => setRenaming(board.id) })} />}
      {menu.at && group && (
        <RowMenu
          at={menu.at}
          onClose={menu.close}
          choices={
            [
              undoChoice(),
              'sep',
              { icon: 'plus', label: 'New canvas', onPick: () => setDraft({ kind: 'board', group: group.id }) },
              { icon: 'pen', label: 'Rename', onPick: () => setRenaming(group.id) },
              { icon: 'up', label: 'Move up', disabled: allGroups[0]?.id === group.id, onPick: () => moveGroup(group, -1) },
              { icon: 'down', label: 'Move down', disabled: allGroups[allGroups.length - 1]?.id === group.id, onPick: () => moveGroup(group, 1) },
              'sep',
              { icon: 'trash', label: 'Delete group', key: 'keeps its canvases', danger: true, onPick: () => deleteGroup(group) },
            ] as Choice[]
          }
        />
      )}
    </div>
  );
}
