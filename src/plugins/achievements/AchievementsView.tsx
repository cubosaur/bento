import { useRef } from 'react';
import { DateField } from '../../components/DateField';
import { Icon } from '../../components/Icon';
import { RowMenu } from '../../components/ItemMenus';
import { TagChip, tagPath, tagVar } from '../../components/TagPicker';
import type { Note } from '../../lib/api';
import { useMenuAt } from '../../lib/app';
import { monthYear } from '../../lib/dates';
import { usePicked } from '../../lib/marquee';
import { AutoText, NotesTools, useNotes } from '../../lib/notes';
import { toast } from '../../lib/signal';
import { useTagsOn } from '../../lib/tags';
import { undoChoice } from '../../lib/undo';

/** The page Achievements: cards, newest first, a line for each month or year between them (the
 *  list: lib/notes.tsx; until the plugins one view with the meeting notes). No card while it is
 *  empty: that page stays empty until there is an achievement. */
export function AchievementsView() {
  const list = useNotes('achievement');
  const { tags, notes, error, change, editFocus, editBlur, byYear, within } = list;
  const tagsOn = useTagsOn();
  /** The menu of a note (a right click on its card, or a finger held on it), and the note it is for. */
  const menu = useMenuAt();
  const menuNote = useRef<string | null>(null);
  const shown = list.visible();
  let month = '';
  const asked = menu.at ? notes.find((n) => n.id === menuNote.current) : undefined;

  /** The achievements that are picked together (lib/marquee.ts: a frame dragged over the cards,
   *  or a click with Ctrl or Shift, as the tasks of a day): the menu of one of them and the
   *  Delete key are then for all of them. The text of an achievement is one field, as the text
   *  of a task: a drag from it is a frame too, unless it has the caret. */
  const removeAll = (ids: string[]) => {
    for (const id of ids) list.remove(id);
    toast(ids.length === 1 ? 'Deleted 1 achievement.' : `Deleted ${ids.length} achievements.`);
  };
  const sel = usePicked({ rows: '.note[data-note]', key: 'note', soft: '.note-body', all: shown.map((n) => n.id), onDelete: removeAll });
  /** The achievements the menu is for: the one it opened on, or all that are picked with it. */
  const group = asked ? sel.group(asked.id).map((id) => list.noteOf(id)).filter((n): n is Note => !!n) : [];
  const many = group.length > 1;
  const sameTag = group.every((n) => n.tagId === group[0]?.tagId);

  return (
    <div className="listv" onPointerDown={sel.frame}>
      <div className="listv-in">
        {/* A new one starts from a dashed card, as a category does on the Tags page. */}
        <div className="listv-head">
          <button className="new-card" onClick={() => list.add()}>
            <Icon name="plus" size={20} />
            <span>Add new achievement</span>
          </button>
        </div>
        {notes.length > 0 && <NotesTools list={list} />}
        {error && <div className="empty-state panel">{error}</div>}
        {!error && within && notes.length > 0 && shown.length === 0 && (
          <div className="empty-state panel">
            <p>No achievements with this tag.</p>
          </div>
        )}
        {shown.map((note, i) => {
          const heading = byYear ? note.day.slice(0, 4) : monthYear(note.day);
          const showMonth = heading !== month;
          month = heading;
          return (
            <div key={note.id} className="note-slot">
              {showMonth && <h3 className="month-h">{heading}</h3>}
              <article
                className={`note panel${sel.has(note.id) ? ' picked' : ''}`}
                data-note={note.id}
                style={{ ...tagVar(tags, note.tagId), '--i': Math.min(i, 12) } as React.CSSProperties}
                {...menu.bind}
                onContextMenu={(e) => {
                  menuNote.current = note.id;
                  menu.bind.onContextMenu(e);
                }}
                onPointerDown={(e) => {
                  menuNote.current = note.id;
                  menu.bind.onPointerDown(e);
                }}
                // With Ctrl or Shift, a click picks the achievement, or lets it go.
                onMouseDown={sel.hold}
                onClickCapture={(e) => {
                  if (!sel.click(e, note.id)) menu.bind.onClickCapture(e);
                }}
                onFocus={(e) => editFocus(note, e.target)}
                onBlur={(e) => editBlur(note, e.currentTarget, e.relatedTarget)}
              >
                <div className="note-meta">
                  <DateField className="note-date" value={note.day} label="Date" onChange={(day) => day && change(note, { day }, true)} />
                  <TagChip tagId={note.tagId} onPick={(id) => change(note, { tagId: id }, true)} placeholder="Tag" />
                </div>
                <AutoText value={note.body} placeholder="What did you do, and why did it matter?" label="Notes" closes onChange={(body) => change(note, { body })} />
              </article>
            </div>
          );
        })}
      </div>
      {/* What can be done with a note is in its menu: no buttons on the card. Several picked: a
          choice is for all of them. */}
      {menu.at && asked && (
        <RowMenu
          at={menu.at}
          width={236}
          onClose={menu.close}
          title={many ? `${group.length} achievements` : undefined}
          choices={[
            undoChoice(),
            'sep',
            many && tagsOn && { icon: 'tag', label: 'Tag', key: sameTag && tags.get(group[0].tagId) ? tagPath(tags, group[0].tagId!) : undefined, tags: { current: sameTag ? group[0].tagId : null, onPick: (id: string | null) => group.forEach((n) => change(n, { tagId: id }, true)) } },
            many && tagsOn && 'sep',
            { icon: 'trash', label: 'Delete', danger: true, onPick: () => (many ? removeAll(group.map((n) => n.id)) : list.remove(asked.id)) },
          ]}
        />
      )}
    </div>
  );
}
