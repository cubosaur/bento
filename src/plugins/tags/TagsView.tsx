import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { DraftField } from '../../components/DraftField';
import { Icon } from '../../components/Icon';
import { RowMenu } from '../../components/ItemMenus';
import { Dialog } from '../../components/Panels';
import { TagMark } from '../../components/TagPicker';
import { api, type Tag } from '../../lib/api';
import { TOUCH_DEVICE, useMenuAt } from '../../lib/app';
import { TAG_COLOR_KEYS, TAG_COLOR_NEXT, TAG_COLORS, tagActions, tagHeld, tagMoved, useSubTags, useTags } from '../../lib/tags';
import { undoChoice } from '../../lib/undo';
import { openCat, toggleCatFold, useFoldedCats } from './fold';
import { inPage } from '../../lib/zoom';

interface Count {
  total: number;
  open: number;
  /** Own events and notes (1.81). */
  events: number;
  notes: number;
}

/** The counts as the server last gave them since Bento opened (`seenKnown`: it answered). */
let seenCounts = new Map<string, Count>();
let seenKnown = false;

/** A tag that is dragged: where the pointer is, and the tag (or "root") it would go under, or
 *  the category it would stand before as a category of its own (at; "" for the last place). */
interface Drag {
  id: string;
  x: number;
  y: number;
  over: string | null;
  at: string | null;
  /** The card at whose edge the line shows, and at which edge. */
  line: { id: string; after: boolean } | null;
  /** Between two tags of a list: the tag it would stand before or after. */
  ins: { id: string; after: boolean } | null;
  /** Over the head or the chip of the tag it is under: a drop merges it into that tag (1.82),
   *  after a yes. */
  merge?: boolean;
}

/** This near the left or the right end of the chip of a tag, a drop is between the tags, in px. */
const CHIP_EDGE = 9;

/** This far from a chip, in the room between two chips, a drop is still next to it, in px. */
const CHIP_NEAR = 10;

/** This near the left or the right edge of a card, a drop is between the cards, in px. */
const EDGE = 34;

const ROOT = 'root';

/** The name of a colour as the menu shows it. */
const cap = (key: string) => key[0].toUpperCase() + key.slice(1);

/** The tags as a picture of how they hang together: one card for each category (a tag at the
 *  top), the tags under it as chips that wrap inside it;
 *  a tag with tags of its own
 *  keeps them in one frame with it. Drag a tag onto another one to put it under it, or between
 *  two chips to put them in order; drag a category to the edge of another card to put the
 *  categories in order (the tasks of a day follow that order). A click on a name changes it;
 *  Enter keeps it and opens a chip for the next tag after it, as Enter in a task does. */
export function TagsView() {
  const tree = useTags();
  /** Sub-tags hidden (lib/tags.ts: the switch in Settings): a card is only its category. */
  const sub = useSubTags();
  /** The categories folded by their own arrow (fold.ts): only their head shows. */
  const folded = useFoldedCats();
  // The counts as they were last seen show until the server answers.
  const [counts, setCounts] = useState<Map<string, Count>>(seenCounts);
  const [known, setKnown] = useState(seenKnown);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The line for a new tag: under `parent`, after the tag `after` of that list (null: the last). */
  const [draft, setDraft] = useState<{ parent: string; after: string | null } | null>(null);
  /** The card of a new category is open: its name is typed (a number: a new field for each one). */
  const [newCat, setNewCat] = useState(0);
  /** Enter in the name of a tag: on with the next one, in a line under it. */
  const goOn = useRef(false);
  /** A drag just ended: the click that follows it is not a click on a name. */
  const justDragged = useRef(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [asking, setAsking] = useState<Tag | null>(null);
  /** The tag whose merge into the tag above it waits for a yes (1.82). */
  const [merging, setMerging] = useState<Tag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  /** The menu of a tag (a right click on its row, or a finger held on it), and the tag it is for. */
  const menu = useMenuAt();
  const menuTag = useRef<Tag | null>(null);

  useEffect(() => {
    api
      .tags()
      .then((data) => {
        seenCounts = new Map(data.tags.map((t) => [t.id, { total: t.total, open: t.open, events: t.events ?? 0, notes: t.notes ?? 0 }]));
        seenKnown = true;
        setCounts(seenCounts);
        setKnown(true);
      })
      .catch(() => undefined);
  }, []);

  /** Items with this tag or a tag under it. */
  const countOf = (id: string): { total: number; open: number } => {
    let total = 0;
    let open = 0;
    for (const t of tree.under(id)) {
      total += counts.get(t)?.total ?? 0;
      open += counts.get(t)?.open ?? 0;
    }
    return { total, open };
  };

  /** The colour a new category gets: one that no category has yet. */
  const nextLook = () => {
    const used = new Set(tree.kids(null).map((t) => t.color));
    return { color: TAG_COLOR_NEXT.find((k) => !used.has(k)) ?? 'grey' };
  };

  /** The category a tag is in opens, so what is new in it shows (a new tag, a dropped tag). */
  const show = (id: string) => openCat(tree.path(id)[0]?.id ?? id);

  /** The chip for a new tag opens: under `parent`, after `after` (null: the last). */
  const line = (parent: string, after: string | null) => {
    show(parent);
    setDraft({ parent, after });
  };

  /** The chip for a new tag gave a name: the tag stands where the chip stood. Enter: the chip
   *  moves after it, for the next one. */
  const addTag = (name: string, stay: boolean): boolean => {
    if (!draft) return false;
    const list = tree.kids(draft.parent);
    const at = draft.after ? list.findIndex((t) => t.id === draft.after) : -1;
    const before = at >= 0 ? (list[at + 1]?.id ?? null) : null;
    const tag = tagActions.create(name, draft.parent, null);
    if (before) tagActions.place(tag.id, draft.parent, before);
    if (stay) setDraft({ parent: draft.parent, after: tag.id });
    return true;
  };

  /** The card of a new category gave a name. Enter: on with its first tag. */
  const addCategory = (name: string, stay: boolean): boolean => {
    const look = nextLook();
    const tag = tagActions.create(name, null, look.color);
    // Enter: on with its first tag; while the sub-tags are hidden, with the next category.
    setNewCat(stay && !sub ? newCat + 1 : 0);
    if (stay && sub) setDraft({ parent: tag.id, after: null });
    return true;
  };

  /** Whether anything has this tag or a tag under it: a task, an event (own or of Google), a
   *  note, a calendar or a person. */
  const used = (id: string): boolean => {
    const under = tree.under(id);
    for (const t of under) {
      const c = counts.get(t);
      if (c && (c.total || c.events || c.notes)) return true;
    }
    // The lists of other plugins that carry tags (lib/tags.ts: tagHolder).
    return tagHeld(under);
  };

  /** A delete asks first whenever something has the tag, the tag has tags under it, or the
   *  counts are not there yet (1.81: until then it asked only for tasks, and Undo cannot bring a
   *  tag back). */
  const remove = (tag: Tag) => {
    if (!known || used(tag.id) || tree.kids(tag.id).length > 0) setAsking(tag);
    else forget(tag);
  };

  /** The tag goes: the server moves what had it to the tag above (or no tag). The lists here that
   *  are saved whole do the same, so a later save does not write the deleted tag back. */
  const forget = (tag: Tag) => {
    tagMoved(tag.id, tag.parentId);
    tagActions.remove(tag.id);
  };

  // ---------- drag a tag onto another one ----------

  /** Over the head or the chip of the tag it is under (not only its card: a drop elsewhere in
   *  its own card must not merge): a drop there merges it into that tag (1.82). */
  const mergeAt = (id: string, x: number, y: number): boolean => {
    const parent = tree.get(id)?.parentId;
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>(':is(.tag-row, .tag-chip)[data-drop]');
    return !!parent && el?.dataset.drop === parent;
  };

  const targetAt = (id: string, x: number, y: number): string | null => {
    const under = document.elementFromPoint(x, y);
    const el = under?.closest<HTMLElement>('[data-drop]');
    const over = el?.dataset.drop ?? null;
    if (!over) return null;
    const tag = tree.get(id);
    // Not onto itself or what is under it, and not where it already is.
    if (over === ROOT) return tag?.parentId ? ROOT : null;
    if (tree.under(id).has(over)) return null;
    if (tag?.parentId !== over) return over;
    // Among the chips of the tag it is under already: the last place there, unless it has it.
    return under?.closest('.tag-chips') && tree.kids(over).at(-1)?.id !== id ? over : null;
  };

  /** Near the left or the right end of the chip of a tag, or in the room between two chips: the
   *  dragged tag would stand before or after that tag, in its list. Inside the frame of a tag
   *  with tags of its own it is among those; right of the frame it is after that tag. Null: not
   *  there, or it stands there already. */
  const insertAt = (id: string, x: number, y: number): { id: string; after: boolean } | null => {
    const under = document.elementFromPoint(x, y);
    let el = under?.closest<HTMLElement>('.tag-chip[data-drop]') ?? null;
    let after = false;
    if (el) {
      const r = el.getBoundingClientRect();
      const edge = Math.min(CHIP_EDGE, r.width / 4);
      if (x > r.right - edge) after = true;
      else if (x >= r.left + edge) return null;
    } else {
      // Between two chips: the nearest one of that line.
      let near = CHIP_NEAR;
      for (const chip of under?.closest('.tag-chips')?.querySelectorAll<HTMLElement>('.tag-chip[data-drop]') ?? []) {
        const r = chip.getBoundingClientRect();
        if (y < r.top || y > r.bottom) continue;
        const d = x < r.left ? r.left - x : x - r.right;
        if (d < 0 || d >= near) continue;
        near = d;
        el = chip;
        after = x > r.right;
      }
      if (!el) return null;
    }
    if (after) {
      const group = el.parentElement?.classList.contains('chip-group') ? el.parentElement : null;
      if (group && group.firstElementChild === el) {
        // After the chip of a tag with tags of its own: before the first of them.
        const next = el.nextElementSibling;
        el = (next?.classList.contains('chip-group') ? next.firstElementChild : next) as HTMLElement | null;
        after = false;
      } else {
        // After the last tag of a frame, right of the frame: after the tag of that frame.
        let node: HTMLElement = el;
        for (let g = node.parentElement; g?.classList.contains('chip-group') && g.lastElementChild === node && x > g.getBoundingClientRect().right; g = node.parentElement) node = g;
        el = node.classList.contains('chip-group') ? (node.firstElementChild as HTMLElement | null) : node;
      }
    }
    const tag = tree.get(el?.dataset.drop);
    if (!tag || tree.under(id).has(tag.id)) return null;
    const list = tree.kids(tag.parentId);
    const i = list.findIndex((t) => t.id === tag.id);
    if ((after ? list[i + 1] : list[i - 1])?.id === id) return null;
    return { id: tag.id, after };
  };

  /** Near the left or the right edge of a card: the dragged tag would be a category before that
   *  card, or after it (the id of the next one; "" for the last place). Null: not at an edge, or
   *  it is there already. */
  const placeAt = (id: string, x: number, y: number): { before: string; line: { id: string; after: boolean } } | null => {
    // (Not over a chip: the chips of a card reach to its edges, and a drop on one is for its tag.)
    if (document.elementFromPoint(x, y)?.closest('.tag-chip, .chip-group')) return null;
    const cards = [...document.querySelectorAll<HTMLElement>('.tag-card[data-cat]')];
    const i = cards.findIndex((c) => {
      const r = c.getBoundingClientRect();
      return x >= r.left - 10 && x <= r.right + 10 && y >= r.top && y <= r.bottom && (x < r.left + EDGE || x > r.right - EDGE);
    });
    if (i < 0) return null;
    const r = cards[i].getBoundingClientRect();
    const ids = cards.map((c) => c.dataset.cat!);
    const after = x >= r.left + EDGE;
    const before = after ? (ids[i + 1] ?? '') : ids[i];
    // Where it stands now: before the category after it.
    const mine = ids.indexOf(id);
    if (before === id || (mine >= 0 && (ids[mine + 1] ?? '') === before)) return null;
    return { before, line: { id: ids[i], after } };
  };

  const startDrag = (e: ReactPointerEvent, id: string) => {
    const target = e.target as HTMLElement;
    if (e.button !== 0 || target.closest('button, input, .menu')) return;
    // A finger scrolls the page; it drags a tag only by its grip.
    if (e.pointerType === 'touch' && !target.closest('.grip')) return;
    if (e.pointerType === 'touch') e.preventDefault();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const move = (ev: PointerEvent) => {
      if (ev.pointerType !== 'touch' && ev.buttons === 0) return finish(false);
      if (!dragRef.current && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      const place = placeAt(id, ev.clientX, ev.clientY);
      const ins = place ? null : insertAt(id, ev.clientX, ev.clientY);
      const merge = !place && !ins && mergeAt(id, ev.clientX, ev.clientY);
      const over = place || ins ? null : merge ? (tree.get(id)?.parentId ?? null) : targetAt(id, ev.clientX, ev.clientY);
      const next: Drag = { id, x: ev.clientX, y: ev.clientY, over, at: place ? place.before : null, line: place ? place.line : null, ins, merge };
      dragRef.current = next;
      setDrag(next);
    };
    const finish = (commit: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', onKey, true);
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (d) {
        justDragged.current = true;
        window.setTimeout(() => (justDragged.current = false), 0);
      }
      if (!commit || !d) return;
      if (d.merge) {
        const tag = tree.get(id);
        if (tag) setMerging(tag);
      } else if (d.at !== null) tagActions.placeCategory(id, d.at || null);
      else if (d.ins) {
        // Between two tags: before the one after the line, in the list of the tag at the line.
        const at = tree.get(d.ins.id);
        if (!at) return;
        const list = tree.kids(at.parentId).filter((t) => t.id !== id);
        const i = list.findIndex((t) => t.id === at.id);
        tagActions.place(id, at.parentId, d.ins.after ? (list[i + 1]?.id ?? null) : at.id);
        show(at.id);
      } else if (d.over === ROOT) tagActions.move(id, null);
      else if (d.over) {
        // Under that tag; under the tag it is under already (among its chips): the last place.
        if (tree.get(id)?.parentId === d.over) tagActions.place(id, d.over, null);
        else tagActions.move(id, d.over);
        // A folded category opens, so the tag shows where it went.
        show(d.over);
      }
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !dragRef.current) return;
      ev.stopPropagation();
      finish(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', onKey, true);
  };

  /** What the head of a card and a chip take from the pointer: the menu of the tag, a drag, and
   *  a click anywhere on it that opens its name (not on the mark of a card, and not after a
   *  drag). The colour is only in the menu (until then a click
   *  on the mark or the dot opened the colours). */
  const bind = (tag: Tag) => ({
    'data-drop': tag.id,
    ...menu.bind,
    onContextMenu: (e: ReactMouseEvent) => {
      menuTag.current = tag;
      menu.bind.onContextMenu(e);
    },
    onPointerDown: (e: ReactPointerEvent) => {
      menuTag.current = tag;
      menu.bind.onPointerDown(e);
      startDrag(e, tag.id);
    },
    onClick: (e: ReactMouseEvent) => {
      if (justDragged.current || renaming === tag.id || (e.target as HTMLElement).closest('button, input, .grip, .tag-bar, .menu')) return;
      setRenaming(tag.id);
    },
  });

  /** The name of a tag, or the field that changes it. */
  const nameOf = (tag: Tag) =>
    renaming === tag.id ? (
      <span className="name-field">
        <input
          autoFocus
          defaultValue={tag.name}
          maxLength={60}
          aria-label="Name of the tag"
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            const name = e.currentTarget.value.trim();
            if (name && name !== tag.name) tagActions.update(tag.id, { name });
            setRenaming(null);
            // Enter: on with the next tag, in a chip after this one (in a category: its tags).
            if (goOn.current) {
              goOn.current = false;
              // (Not while the sub-tags are hidden: the chip would be one of them.)
              if (!sub) return;
              if (tag.parentId && tree.get(tag.parentId)) line(tag.parentId, tag.id);
              else line(tag.id, null);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              goOn.current = true;
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.currentTarget.value = tag.name;
              e.currentTarget.blur();
            }
          }}
        />
      </span>
    ) : (
      <span className="tag-name" title="Click to rename. Right-click for more.">
        {tag.name}
      </span>
    );

  const tasks = (count: { total: number; open: number }) => `${count.total} ${count.total === 1 ? 'task' : 'tasks'}, ${count.open} open`;

  /** The head of a card: its category. The mark of the card is its colour; the arrow at its end
   *  folds the tags under it away (as the arrow of a task with sub-tasks: up while they show).
   *  While the sub-tags are hidden it has no number. */
  const head = (tag: Tag) => {
    const count = countOf(tag.id);
    const shut = folded.has(tag.id);
    return (
      <div className={`tag-row head${drag?.over === tag.id ? ' hot' : ''}${drag?.id === tag.id ? ' dragging' : ''}`} style={{ '--c': tree.color(tag.id) } as CSSProperties} {...bind(tag)}>
        <i className="tag-bar" />
        <span className="grip" title="Drag onto a tag to put it under it, or to the edge of a card to put the categories in order">
          <Icon name="grip" size={14} />
        </span>
        {nameOf(tag)}
        {renaming !== tag.id && <span className="grow" />}
        {sub && count.total > 0 && (
          <span className="tag-count" title={tasks(count)}>
            {count.total}
          </span>
        )}
        {sub && tree.kids(tag.id).length > 0 && (
          <button className="icon-btn note-fold" aria-expanded={!shut} aria-label={shut ? `Show the tags of ${tag.name}` : `Hide the tags of ${tag.name}`} title={shut ? 'Show its tags' : 'Hide its tags'} onClick={() => toggleCatFold(tag.id)}>
            <Icon name="down" size={16} />
          </button>
        )}
      </div>
    );
  };

  /** Where a dragged tag would land next to this tag: a line before or after it. */
  const insOf = (tag: Tag) => (drag?.ins?.id === tag.id ? (drag.ins.after ? ' ins-after' : ' ins-before') : '');

  /** A tag under a category: a chip. `own`: it has tags of its own, and its frame shows the line
   *  of a drop and that it is dragged. */
  const chip = (tag: Tag, depth: number, own: boolean) => {
    const count = countOf(tag.id);
    return (
      <span key={tag.id} className={`tag-chip${depth > 1 ? ' small' : ''}${drag?.over === tag.id ? ' hot' : ''}${own ? '' : `${drag?.id === tag.id ? ' dragging' : ''}${insOf(tag)}`}`} style={{ '--c': tree.color(tag.id) } as CSSProperties} {...bind(tag)}>
        {/* A finger scrolls the page: it drags a chip by this handle. */}
        {TOUCH_DEVICE && (
          <span className="grip">
            <Icon name="grip" size={12} />
          </span>
        )}
        <TagMark />
        {nameOf(tag)}
        {count.total > 0 && renaming !== tag.id && (
          <span className="chip-count" title={tasks(count)}>
            {count.total}
          </span>
        )}
      </span>
    );
  };

  /** The chip for a new tag: the mark the tag will have, and the field. */
  const draftChip = (parent: string, depth: number) => (
    <span key="draft" className={`tag-chip draft${depth > 1 ? ' small' : ''}`} style={{ '--c': tree.color(parent) } as CSSProperties}>
      <TagMark />
      <DraftField key={`${draft?.parent}:${draft?.after}`} placeholder="New tag…" label="Name of the new tag" max={60} onAdd={addTag} onClose={() => setDraft(null)} />
    </span>
  );

  /** The tags under `parent`, one after the other, with the chip for a new one where it is open.
   *  A tag with tags of its own (or with the chip for its first one) keeps them in one frame. */
  const chips = (parent: string, depth: number): ReactNode[] => {
    const kids = tree.kids(parent);
    const here = draft?.parent === parent;
    return [
      ...kids.flatMap((tag) => {
        const own = tree.kids(tag.id).length > 0 || draft?.parent === tag.id;
        return [
          own ? (
            <span key={tag.id} className={`chip-group${drag?.id === tag.id ? ' dragging' : ''}${insOf(tag)}`} style={{ '--c': tree.color(tag.id) } as CSSProperties}>
              {chip(tag, depth, true)}
              {chips(tag.id, depth + 1)}
            </span>
          ) : (
            chip(tag, depth, false)
          ),
          here && draft?.after === tag.id && draftChip(parent, depth),
        ];
      }),
      here && !kids.some((t) => t.id === draft?.after) && draftChip(parent, depth),
    ];
  };

  const categories = tree.kids(null);
  const dragged = drag ? tree.get(drag.id) : undefined;
  const parentOfAsked = asking ? tree.get(asking.parentId) : undefined;
  const mergeInto = merging ? tree.get(merging.parentId) : undefined;

  return (
    <div className={`tagsv${drag ? ' is-dragging' : ''}`}>
      {/* Add new tag: a dashed card over the whole width at the top, as on the pages of notes
          (1.56; until then "New category" was the last card). It makes a tag at
          the top (a category); a tag dragged onto it becomes one. */}
      <div className="tags-head">
        {newCat ? (
          <section className="tag-card shut" style={{ '--c': TAG_COLORS[nextLook().color] } as CSSProperties}>
            <div className="tag-row head draft">
              <i className="tag-bar" />
              <span className="grip" aria-hidden="true" />
              <DraftField key={newCat} placeholder="New tag…" label="Name of the new tag" max={60} onAdd={addCategory} onClose={() => setNewCat(0)} />
            </div>
          </section>
        ) : (
          <button className={`new-card${drag?.over === ROOT ? ' hot' : ''}`} data-drop={ROOT} onClick={() => setNewCat(1)}>
            <Icon name={drag ? 'umbrella' : 'plus'} size={20} />
            <span>{drag ? 'Drop here to make it a category' : 'Add new tag'}</span>
          </button>
        )}
      </div>
      <div className="tags-board">
        {categories.map((root, i) => {
          // Its tags show: the sub-tags are not hidden, and the category is not folded.
          const open = sub && !folded.has(root.id);
          return (
            <section
              key={root.id}
              className={`tag-card${open ? '' : ' shut'}${drag?.over === root.id && !drag.merge ? ' hot' : ''}${drag?.line?.id === root.id ? (drag.line.after ? ' ins-after' : ' ins-before') : ''}`}
              style={{ '--c': tree.color(root.id), '--i': i } as CSSProperties}
              data-drop={root.id}
              data-cat={root.id}
            >
              {head(root)}
              {open && (
                <div className="tag-chips">
                  {chips(root.id, 1)}
                  <button className="tag-chip chip-add" aria-label="Add a tag" title="Add a tag" onClick={() => line(root.id, null)}>
                    <Icon name="plus" size={12} />
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </div>
      {drag && dragged && (
        <div className="tag-ghost tagchip" style={{ left: inPage(drag.x) + 12, top: inPage(drag.y) + 10, '--c': tree.color(dragged.id) } as CSSProperties}>
          <TagMark />
          {/* Over the tag above it: what a drop does, as the copy at the pointer says. */}
          {drag.merge ? `Merge ${dragged.name} to ${tree.get(dragged.parentId)?.name ?? ''}` : dragged.name}
        </div>
      )}
      {menu.at && menuTag.current && (
        <RowMenu
          at={menu.at}
          onClose={menu.close}
          choices={((tag: Tag) => [
            undoChoice(),
            'sep' as const,
            // (Not while the sub-tags are hidden: the new one would be one of them.)
            { icon: 'plus', label: 'Add a tag under it', disabled: !sub, onPick: () => line(tag.id, null) },
            { icon: 'pen', label: 'Rename', onPick: () => setRenaming(tag.id) },
            // The one place where a tag gets its colour.
            {
              icon: 'palette',
              label: 'Colour',
              sub: [
                ...TAG_COLOR_KEYS.map((k) => ({ icon: 'palette', dot: TAG_COLORS[k], label: cap(k), key: tag.color === k ? '✓' : undefined, onPick: () => tagActions.update(tag.id, { color: k }) })),
                ...(tree.get(tag.parentId)
                  ? ['sep' as const, { icon: 'palette', dot: tree.color(tag.parentId), label: `Same as ${tree.get(tag.parentId)!.name}`, key: tag.color ? undefined : '✓', onPick: () => tagActions.update(tag.id, { color: null }) }]
                  : []),
              ],
            },
            // A tag under another one (1.82): the same as a drop on that tag.
            !!tag.parentId && { icon: 'merge', label: 'Merge to parent', key: tree.get(tag.parentId)?.name, onPick: () => setMerging(tag) },
            'sep' as const,
            { icon: 'trash', label: 'Delete', danger: true, onPick: () => remove(tag) },
          ])(menuTag.current)}
        />
      )}
      {asking && (
        <Dialog title={`Delete “${asking.name}”?`} onClose={() => setAsking(null)}>
          <p>
            {parentOfAsked ? `What has this tag (tasks, events, notes, canvases), and the tags under it, move to “${parentOfAsked.name}”.` : 'What has this tag (tasks, events, notes, canvases) has no tag after that, and the tags under it become categories.'} Nothing else is deleted.
          </p>
          <div className="actions">
            <button className="btn" onClick={() => setAsking(null)}>
              Cancel
            </button>
            <button
              className="btn primary"
              autoFocus
              onClick={() => {
                forget(asking);
                setAsking(null);
              }}
            >
              Delete the tag
            </button>
          </div>
        </Dialog>
      )}
      {/* Merge to parent (1.82): the tag goes as a delete does, and what had it gets the tag above. */}
      {merging && mergeInto && (
        <Dialog title={`Merge “${merging.name}” to “${mergeInto.name}”?`} onClose={() => setMerging(null)}>
          <p>
            Everything with “{merging.name}” gets “{mergeInto.name}”{tree.kids(merging.id).length > 0 ? `, and the tags under it go under “${mergeInto.name}”` : ''}. “{merging.name}” goes.
          </p>
          <div className="actions">
            <button className="btn" onClick={() => setMerging(null)}>
              Cancel
            </button>
            <button
              className="btn primary"
              autoFocus
              onClick={() => {
                forget(merging);
                setMerging(null);
              }}
            >
              Merge
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
