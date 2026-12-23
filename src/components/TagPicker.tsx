import { useRef, useState, type CSSProperties } from 'react';
import { useSubTags, useTags, useTagsOn, type TagTree } from '../lib/tags';
import { Icon } from './Icon';
import { Floating } from './ItemMenus';

/** The colour of a tag, for a chip or a dot (CSS reads it as --c). */
export const tagVar = (tree: TagTree, id: string | null | undefined) => ({ '--c': tree.color(id) }) as CSSProperties;

/** The colour of a tag next to its name (a list of tags, a chip, the Tags page): a round dot.
 *  Only a colour since 1.55: tags have no shapes, and the end of a row (a task,
 *  a meeting, an event) shows no mark of its tag. The colour is --c of the dot or of what is
 *  around it. */
export function TagMark({ className, style }: { className?: string; style?: CSSProperties }) {
  return <i className={`tag-dot${className ? ` ${className}` : ''}`} style={style} />;
}

/** The name of a tag with the tags above it ("Work › Project Alpha"), so a tag under a category
 *  says where it belongs. */
export const tagPath = (tree: TagTree, id: string) =>
  tree
    .path(id)
    .map((t) => t.name)
    .join(' › ');

/** That name in a chip: the tags above it first, a little lighter. */
export function PathName({ tree, id }: { tree: TagTree; id: string }) {
  const path = tree.path(id);
  const up = path.slice(0, -1);
  return (
    <span className="tagchip-name">
      {up.length > 0 && <span className="tagchip-up">{up.map((t) => t.name).join(' › ')} › </span>}
      {path[path.length - 1]?.name}
    </span>
  );
}

/** A tag as a small pill: a dot in its colour and its name, with the tags above it. With
 *  onPick it is a button that opens the list of tags, in the look of Participation (1.35): the
 *  mark, the whole path (or `placeholder`) and an arrow down. */
export function TagChip({ tagId, onPick, placeholder, clearLabel }: { tagId: string | null; onPick?: (id: string | null) => void; placeholder?: string; clearLabel?: string }) {
  const tree = useTags();
  const on = useTagsOn();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const tag = tree.get(tagId);
  // Tags are off (the Tags plugin): no chip, and no button to pick one.
  if (!on) return null;
  if (!onPick) {
    if (!tag) return null;
    return (
      <span className="tagchip" style={tagVar(tree, tag.id)} title={tree.path(tag.id).map((t) => t.name).join(' › ')}>
        <TagMark />
        <PathName tree={tree} id={tag.id} />
      </span>
    );
  }
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`btn tag-drop${tag ? '' : ' none'}`}
        style={tag ? tagVar(tree, tag.id) : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={tag ? `Tag: ${tree.path(tag.id).map((t) => t.name).join(' › ')}. Click to change it.` : 'Pick a tag'}
        aria-label={tag ? `Tag: ${tag.name}` : 'Pick a tag'}
        onClick={() => setOpen(!open)}
      >
        {tag && <TagMark />}
        {tag ? <PathName tree={tree} id={tag.id} /> : <span className="tagchip-name">{placeholder ?? 'No tag'}</span>}
        <Icon name="down" size={13} />
      </button>
      {open && ref.current && (
        <TagMenu
          anchor={ref.current}
          current={tag?.id ?? null}
          clearLabel={clearLabel}
          onClose={() => setOpen(false)}
          onPick={(id) => {
            setOpen(false);
            onPick(id);
          }}
        />
      )}
    </>
  );
}

export const TAG_MENU_W = 248;

/** The list of tags to pick from, with the tags under a tag moved in. It is the inside of a menu
 *  (TagMenu under a chip, Tag in a right-click menu). No field to find one since 1.39:
 *  new tags are made on the Tags page. */
export function TagList({ current, onPick, clearLabel = 'Clear tag' }: { current: string | null; onPick: (id: string | null) => void; clearLabel?: string }) {
  const tree = useTags();
  const sub = useSubTags();
  const all = tree.flat();
  // Sub-tags hidden (Settings, Plugins, Tags): the categories, and the tag that is set with the
  // tags above it, so the list still says what the thing has.
  const kept = new Set(sub || !current ? [] : tree.path(current).map((t) => t.id));
  const rows = sub ? all : all.filter((r) => r.depth === 0 || kept.has(r.tag.id));
  return (
    <>
      <div className="tag-menu-list" role="listbox">
        {rows.map(({ tag, depth }) => (
          <button key={tag.id} role="option" aria-selected={tag.id === current} className={tag.id === current ? 'active' : undefined} style={{ paddingLeft: 10 + depth * 16 }} onClick={() => onPick(tag.id)}>
            <TagMark style={tagVar(tree, tag.id)} />
            <span className="label">{tag.name}</span>
          </button>
        ))}
        {rows.length === 0 && <div className="menu-empty">No tags yet.</div>}
      </div>
      {current && <div className="sep" />}
      {current && (
        <button onClick={() => onPick(null)}>
          <Icon name="close" size={14} />
          <span className="label">{clearLabel}</span>
        </button>
      )}
    </>
  );
}

/** The list of tags under a chip. */
export function TagMenu({ anchor, current, clearLabel, onPick, onClose }: { anchor: HTMLElement; current: string | null; clearLabel?: string; onPick: (id: string | null) => void; onClose: () => void }) {
  return (
    <Floating anchor={anchor} align="left" width={TAG_MENU_W} className="tag-menu" onClose={onClose}>
      <TagList current={current} clearLabel={clearLabel} onPick={onPick} />
    </Floating>
  );
}
