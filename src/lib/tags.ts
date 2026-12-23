import { useMemo } from 'react';
import { newId, type Tag } from './api';
import { bootSignal } from './boot';
import { ask, useService } from './plugins';
import { hasKept, share, synced } from './prefs';
import { overlay, own, queue, Shadow } from './outbox';
import { Signal, useSignal } from './signal';
import { remember } from './undo';

/** The colours a tag can have, in the order of the picker (three rows of six: warm, cool, the
 *  rest). The ink colours of the sketches (notes/canvas/palette.ts) and tones between them. */
export const TAG_COLORS: Record<string, string> = {
  red: '#ff5a4e',
  coral: '#ff8a65',
  orange: '#f29d49',
  amber: '#f2b544',
  yellow: '#f4d35e',
  lime: '#b9d85c',
  green: '#4cc38a',
  mint: '#7fdcb5',
  teal: '#45c4c0',
  sky: '#6cc3ff',
  blue: '#5b9dff',
  indigo: '#7f8cf7',
  violet: '#a99cf5',
  purple: '#c58bf2',
  pink: '#f06ba8',
  rose: '#ff8fa3',
  sand: '#cdb892',
  grey: '#9c9c9c',
};
export const TAG_COLOR_KEYS = Object.keys(TAG_COLORS);
/** A new category (a tag at the top) takes the first of these that no category has yet: colours far apart first. */
export const TAG_COLOR_NEXT = ['violet', 'blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'sky', 'lime', 'purple', 'coral', 'mint', 'amber', 'indigo', 'rose', 'sand', 'grey'];
const NO_COLOR = '#8a8a8a';

export const tagsSignal = new Signal<Tag[]>([]);
// From the copy on this device at once, then from the server (lib/boot.ts).
const shadow = new Shadow<Tag>();
bootSignal('tags', tagsSignal, {
  mine: (theirs) => {
    shadow.saw(theirs);
    return overlay('tag:', theirs, (v) => v as Tag);
  },
});
shadow.saw(tagsSignal.value);
/** A deleted tag stands for the tag it was under (the server moves what carried it there). */
const moved = new Map<string, string | null>();

export interface TagTree {
  all: Tag[];
  get(id: string | null | undefined): Tag | undefined;
  /** The tags right under a tag; null: the categories (the tags at the top). */
  kids(id: string | null): Tag[];
  /** The colour a tag shows: its own, or that of the nearest tag above it with one. */
  color(id: string | null | undefined): string;
  /** From the category down to the tag. */
  path(id: string): Tag[];
  /** The tag and all tags under it. */
  under(id: string): Set<string>;
  /** All tags in tree order, with how deep each is. */
  flat(): { tag: Tag; depth: number }[];
}

export function buildTree(tags: Tag[]): TagTree {
  const byId = new Map(tags.map((t) => [t.id, t]));
  const kids = new Map<string | null, Tag[]>();
  for (const t of tags) {
    const parent = t.parentId && byId.has(t.parentId) ? t.parentId : null;
    const list = kids.get(parent) ?? [];
    list.push(t);
    kids.set(parent, list);
  }
  for (const list of kids.values()) list.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const get = (id: string | null | undefined): Tag | undefined => {
    let cur = id;
    for (let i = 0; cur && i < 32; i++) {
      const t = byId.get(cur);
      if (t) return t;
      if (!moved.has(cur)) return undefined;
      cur = moved.get(cur);
    }
    return undefined;
  };
  const path = (id: string): Tag[] => {
    const out: Tag[] = [];
    for (let t = get(id), i = 0; t && i < 32; t = t.parentId ? byId.get(t.parentId) : undefined, i++) out.unshift(t);
    return out;
  };
  const tree: TagTree = {
    all: tags,
    get,
    kids: (id) => kids.get(id) ?? [],
    color: (id) => {
      const own = path(id ?? '').reverse().find((t) => t.color && TAG_COLORS[t.color]);
      return own ? TAG_COLORS[own.color!] : NO_COLOR;
    },
    path,
    under: (id) => {
      const out = new Set<string>();
      const walk = (cur: string) => {
        if (out.has(cur)) return;
        out.add(cur);
        for (const k of tree.kids(cur)) walk(k.id);
      };
      walk(id);
      return out;
    },
    flat: () => {
      const out: { tag: Tag; depth: number }[] = [];
      const walk = (parent: string | null, depth: number) => {
        for (const t of tree.kids(parent)) {
          out.push({ tag: t, depth });
          if (depth < 32) walk(t.id, depth + 1);
        }
      };
      walk(null, 0);
      return out;
    },
  };
  return tree;
}

/* Tags are a plugin (src/plugins/tags): while it is off, nothing has a tag. The tags themselves
 * stay as they are (`tagsSignal`, and the tag each task, event and note keeps): the page only
 * does not see them, so no colour, no Tag in a menu, no order by category, and a new thing gets
 * none. Every reader of the tags goes through `useTags` or `liveTags`, never `tagsSignal`. */

const NONE: Tag[] = [];

/** The tags, outside a component; none while tags are off. */
export const liveTags = (): Tag[] => (ask('tags') ? tagsSignal.value : NONE);

/** True while tags are on (a component is drawn again when that changes). */
export const useTagsOn = (): boolean => !!useService('tags');

export function useTags(): TagTree {
  const tags = useSignal(tagsSignal);
  const on = useTagsOn();
  return useMemo(() => buildTree(on ? tags : NONE), [tags, on]);
}

/* Sub-tags, shown or hidden (for many tags under
 * few categories: no scroll through all of them every time). Hidden: the lists of tags to pick
 * from and the Tags page show only the categories. Only a view, one for all devices since 1.114
 * (lib/prefs.ts), and kept on the device too: every tag
 * stays as it is, and what has a tag under a category keeps it, with its name and colour. The switch
 * is in Settings, Plugins, Tags, and nowhere else. */
const SUB_KEY = 'bento.tags.sub';

function readSub(): boolean {
  try {
    return localStorage.getItem(SUB_KEY) !== 'off';
  } catch {
    return true;
  }
}

export const subTags = new Signal<boolean>(readSub());

function keepSub(on: boolean): void {
  subTags.set(on);
  try {
    localStorage.setItem(SUB_KEY, on ? 'on' : 'off');
  } catch {
    // Not kept: the choice still holds until the page is loaded again.
  }
}

synced<boolean>({ name: 'tags.sub', get: () => subTags.value, apply: keepSub, parse: (v) => (typeof v === 'boolean' ? v : undefined), stored: () => hasKept(SUB_KEY) });

export function setSubTags(on: boolean): void {
  keepSub(on);
  share('tags.sub');
}

/** True while the tags under the categories show. */
export const useSubTags = (): boolean => useSignal(subTags);

/** A list outside the tags whose things carry a tag and that is saved whole (the linked
 *  calendars). The Tags page asks it before a tag is deleted, and tells it
 *  where the tag went, so a later save of that list does not write the deleted tag back. */
export interface TagHolder {
  /** Something in the list has one of these tags. */
  has: (ids: Set<string>) => boolean;
  /** The tag is gone: what had it has `to` now (null: none). */
  moved: (id: string, to: string | null) => void;
}
const holders: TagHolder[] = [];
export const tagHolder = (holder: TagHolder): void => void holders.push(holder);
export const tagHeld = (ids: Set<string>): boolean => holders.some((h) => h.has(ids));
export const tagMoved = (id: string, to: string | null): void => holders.forEach((h) => h.moved(id, to));

// (alone: what has the tag is sent after it.)
const save = (tag: Tag) => queue(`tag:${tag.id}`, { path: `/api/tags/${tag.id}`, body: tag, before: shadow.next(tag), alone: true });

/** The tag is gone from the list: what was under it is under the tag above it. */
function takeOut(id: string): void {
  const tag = tagsSignal.value.find((t) => t.id === id);
  if (!tag) return;
  moved.set(id, tag.parentId);
  tagsSignal.set(tagsSignal.value.filter((t) => t.id !== id).map((t) => (t.parentId === id ? { ...t, parentId: tag.parentId } : t)));
}

// Another window changed a tag, or the server put the changes of two devices together.
own('tag:', {
  apply: (id, v) => {
    const tag = v as Tag | null;
    shadow.set(id, tag);
    if (!tag) return takeOut(id);
    const all = tagsSignal.value;
    moved.delete(id);
    tagsSignal.set(all.some((t) => t.id === id) ? all.map((t) => (t.id === id ? tag : t)) : [...all, tag]);
  },
});

/** A tag as it was (Undo) or became (Redo), 1.57: in the list and saved. */
function setTagTo(tag: Tag): void {
  const all = tagsSignal.value;
  tagsSignal.set(all.some((t) => t.id === tag.id) ? all.map((t) => (t.id === tag.id ? tag : t)) : [...all, tag]);
  moved.delete(tag.id);
  void save(tag);
}

export const tagActions = {
  create(name: string, parentId: string | null, color: string | null = null): Tag {
    const siblings = tagsSignal.value.filter((t) => t.parentId === parentId);
    const tag: Tag = { id: newId(), name, parentId, color, sort: siblings.reduce((m, t) => Math.max(m, t.sort), 0) + 1 };
    tagsSignal.set([...tagsSignal.value, tag]);
    void save(tag);
    remember('new tag', () => tagActions.remove(tag.id), () => setTagTo(tag));
    return tag;
  },
  update(id: string, change: Partial<Pick<Tag, 'name' | 'parentId' | 'color' | 'sort'>>): void {
    const tag = tagsSignal.value.find((t) => t.id === id);
    if (!tag) return;
    const next = { ...tag, ...change };
    tagsSignal.set(tagsSignal.value.map((t) => (t.id === id ? next : t)));
    void save(next);
    // A name is kept when its field is left: a step of its own.
    const label = next.name !== tag.name ? 'rename' : next.color !== tag.color ? 'colour' : 'move';
    if (JSON.stringify(next) !== JSON.stringify(tag)) remember(label, () => setTagTo(tag), () => setTagTo(next), label === 'rename');
  },
  /** Put a tag under another one (null: make it a category), last in that list. */
  move(id: string, parentId: string | null): void {
    const tree = buildTree(tagsSignal.value);
    if (parentId && tree.under(id).has(parentId)) return;
    const siblings = tagsSignal.value.filter((t) => t.parentId === parentId && t.id !== id);
    tagActions.update(id, { parentId, sort: siblings.reduce((m, t) => Math.max(m, t.sort), 0) + 1 });
  },
  /** Put a tag at a place: under `parentId` (null: a category), before the tag `beforeId` of
   *  that list (null: the last). The tags of the list are numbered again, and only the ones
   *  whose place changed are saved. */
  place(id: string, parentId: string | null, beforeId: string | null): void {
    const tree = buildTree(tagsSignal.value);
    const tag = tree.get(id);
    if (!tag || beforeId === id || (parentId && tree.under(id).has(parentId))) return;
    const list = tree.kids(parentId).filter((t) => t.id !== id);
    const at = beforeId ? list.findIndex((t) => t.id === beforeId) : -1;
    list.splice(at < 0 ? list.length : at, 0, tag);
    const changed: Tag[] = [];
    const was = tagsSignal.value;
    const order = new Map(list.map((t, n) => [t.id, n + 1]));
    tagsSignal.set(
      tagsSignal.value.map((t) => {
        const sort = order.get(t.id);
        if (sort === undefined || (t.sort === sort && (t.id !== id || t.parentId === parentId))) return t;
        const next = { ...t, sort, parentId: t.id === id ? parentId : t.parentId };
        changed.push(next);
        return next;
      }),
    );
    for (const t of changed) void save(t);
    const before = changed.map((t) => was.find((w) => w.id === t.id)!).filter(Boolean);
    if (changed.length) remember('move', () => before.forEach(setTagTo), () => changed.forEach(setTagTo));
  },
  /** Make a tag a category at a place: before the category `beforeId` (null: the last). */
  placeCategory(id: string, beforeId: string | null): void {
    tagActions.place(id, null, beforeId);
  },
  remove(id: string): void {
    if (!tagsSignal.value.some((t) => t.id === id)) return;
    takeOut(id);
    shadow.set(id, null);
    void queue(`tag:${id}`, { method: 'DELETE', path: `/api/tags/${id}`, alone: true });
  },
};

/** The tag whose name is this text (any case), or the only tag whose name starts with it. */
export function findTagByName(tags: Tag[], name: string): Tag | undefined {
  const n = name.trim().toLowerCase();
  if (!n) return undefined;
  const exact = tags.find((t) => t.name.toLowerCase() === n);
  if (exact) return exact;
  const starts = tags.filter((t) => t.name.toLowerCase().startsWith(n));
  return starts.length === 1 ? starts[0] : undefined;
}
