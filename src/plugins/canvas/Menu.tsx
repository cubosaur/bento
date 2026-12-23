import { Icon } from '../../components/Icon';
import { RowMenu, type Choice } from '../../components/ItemMenus';
import { TOUCH_DEVICE } from '../../lib/app';
import { useSignal } from '../../lib/signal';
import { redoChoice, undoChoice } from '../../lib/undo';
import type { Session } from './doc';
import { framesInOrder, openLink, type Editor } from './editor';
import { bounds } from './geometry';
import type { CanvasElement } from './model';
import { backgroundChoice } from './Toolbars';

const NAMES: Record<CanvasElement['type'], [one: string, many: string]> = {
  text: ['text', 'texts'],
  sticky: ['note', 'notes'],
  image: ['picture', 'pictures'],
  pen: ['line', 'lines'],
  shape: ['shape', 'shapes'],
  arrow: ['arrow', 'arrows'],
  frame: ['frame', 'frames'],
  link: ['link', 'links'],
};

/** "3 pictures", or "5 things" when they differ. */
const countOf = (els: CanvasElement[]): string => `${els.length} ${els.every((e) => e.type === els[0].type) ? NAMES[els[0].type][1] : 'things'}`;

/** The right-click menu (touch and hold): of what is picked, or of the empty canvas. */
export function CanvasMenu({ editor, session }: { editor: Editor; session: Session }) {
  const at = useSignal(editor.menu);
  if (!at) return null;
  const sel = editor.selected();
  const key = (keys: string) => (TOUCH_DEVICE ? undefined : keys);
  const on = (is: boolean, keys: string) => (is ? <Icon name="check" size={14} /> : key(keys));
  const images = sel.filter((e) => e.type === 'image');
  const single = sel.length === 1 ? sel[0] : null;
  const isLocked = sel.length > 0 && sel.every((e) => e.locked);

  const picked = (): (Choice | false | null)[] => [
    undoChoice(),
    'sep',
    single?.type === 'link' && { icon: 'link', label: 'Open link', onPick: () => openLink(single) },
    !!single && !isLocked && ['text', 'sticky', 'shape', 'frame'].includes(single.type) && { icon: 'text', label: single.type === 'frame' ? 'Rename' : 'Write', key: key('Enter'), onPick: () => editor.startEditing(single.id) },
    !isLocked &&
      images.length > 0 && {
        icon: 'image',
        label: 'Picture',
        sub: [
          { icon: 'crop', label: 'Crop', key: key('X'), disabled: images.length !== 1, onPick: () => editor.startCrop(images[0].id) },
          { icon: 'flipH', label: 'Flip horizontal', key: key('Shift+H'), onPick: () => editor.flipX() },
          { icon: 'flipV', label: 'Flip vertical', key: key('Shift+V'), onPick: () => editor.flipY() },
          { icon: 'gray', label: 'Greyscale', key: on(images.every((e) => e.type === 'image' && e.gray), 'G'), onPick: () => editor.toggleGray() },
          { icon: 'undo', label: 'As it was added', onPick: () => editor.resetImage() },
          { icon: 'copy', label: 'Copy the picture', key: key('Ctrl+Shift+C'), disabled: images.length !== 1, onPick: () => void editor.copyImage() },
        ],
      },
    !isLocked &&
      sel.length > 1 && {
        icon: 'alignL',
        label: 'Align',
        sub: [
          { icon: 'alignL', label: 'Left', key: key('Alt+A'), onPick: () => editor.align('left') },
          { icon: 'alignC', label: 'Centre', key: key('Alt+H'), onPick: () => editor.align('center') },
          { icon: 'alignR', label: 'Right', key: key('Alt+D'), onPick: () => editor.align('right') },
          'sep',
          { icon: 'alignT', label: 'Top', key: key('Alt+W'), onPick: () => editor.align('top') },
          { icon: 'alignM', label: 'Middle', key: key('Alt+V'), onPick: () => editor.align('middle') },
          { icon: 'alignB', label: 'Bottom', key: key('Alt+S'), onPick: () => editor.align('bottom') },
          'sep',
          { icon: 'spreadH', label: 'Spread sideways', disabled: sel.length < 3, onPick: () => editor.distribute('x') },
          { icon: 'spreadV', label: 'Spread up and down', disabled: sel.length < 3, onPick: () => editor.distribute('y') },
          { icon: 'rows', label: 'Arrange in rows', onPick: () => editor.arrange() },
        ],
      },
    !isLocked && {
      icon: 'front',
      label: 'Order',
      sub: [
        { icon: 'front', label: 'Bring to front', key: key('Ctrl+]'), onPick: () => editor.front() },
        { icon: 'back', label: 'Send to back', key: key('Ctrl+['), onPick: () => editor.back() },
      ],
    },
    !isLocked && sel.some((e) => e.group) && { icon: 'ungroup', label: 'Ungroup', key: key('Ctrl+Shift+G'), onPick: () => editor.ungroup() },
    !isLocked && sel.length > 1 && !sel.some((e) => e.group) && { icon: 'group', label: 'Group', key: key('Ctrl+G'), onPick: () => editor.group() },
    !isLocked && sel.some((e) => e.r) && editor.rotatable().length > 0 && { icon: 'undo', label: 'Straighten', onPick: () => editor.resetRotation() },
    'sep',
    { icon: isLocked ? 'unlock' : 'lock', label: isLocked ? 'Unlock' : 'Lock', key: key('Ctrl+Shift+L'), onPick: () => editor.toggleLock() },
    { icon: 'copy', label: 'Copy', key: key('Ctrl+C'), onPick: () => editor.copy() },
    { icon: 'plus', label: 'Duplicate', key: key('Ctrl+D'), onPick: () => editor.duplicate() },
    { icon: 'fit', label: 'Zoom to it', key: key('Z'), onPick: () => editor.fitSelection() },
    editor.forTray().length > 0 && { icon: 'tray', label: 'Move to tray', onPick: () => editor.toTray() },
    'sep',
    { icon: 'trash', label: 'Delete', key: key('Del'), danger: true, disabled: isLocked, onPick: () => editor.deleteSelection() },
  ];

  const empty = (): (Choice | false | null)[] => {
    const frames = framesInOrder(session.store.all());
    return [
      undoChoice(),
      redoChoice(),
      'sep',
      { icon: 'image', label: 'Add a picture', key: key('I'), onPick: () => editor.pickFiles(at.world) },
      { icon: 'text', label: 'Add a text', key: key('T'), onPick: () => editor.createTextLike('text', at.world) },
      { icon: 'note', label: 'Add a sticky note', key: key('N'), onPick: () => editor.createTextLike('sticky', at.world) },
      { icon: 'paste', label: 'Paste', key: key('Ctrl+V'), onPick: () => void editor.pasteAt(at.world) },
      'sep',
      { icon: 'selectAll', label: 'Select all', key: key('Ctrl+A'), onPick: () => editor.selectAll() },
      { icon: 'fit', label: 'Fit all', key: key('Z'), onPick: () => editor.fitAll() },
      frames.length > 0 && { icon: 'frame', label: 'Frames', sub: frames.map((f): Choice => ({ icon: 'frame', label: f.name || 'Frame', onPick: () => editor.showRect(bounds(f)) })) },
      backgroundChoice(),
      { icon: editor.full.value ? 'collapse' : 'expand', label: editor.full.value ? 'The rest of Bento' : 'Only the canvas', key: key('Tab'), onPick: () => editor.full.set(!editor.full.value) },
      !TOUCH_DEVICE && { icon: 'help', label: 'Keys', key: key('H'), onPick: () => editor.help.set(true) },
    ];
  };

  // (A new place opens a new menu, not the list that was open in the one before.)
  return <RowMenu key={`${at.x} ${at.y}`} at={at} width={224} title={sel.length > 1 ? countOf(sel) : undefined} choices={sel.length ? picked() : empty()} onClose={() => editor.menu.set(null)} />;
}
