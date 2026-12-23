import { Fragment } from 'react';
import { Dialog } from '../../components/Panels';

type Row = [keys: string[], what: string];

const SECTIONS: [title: string, rows: Row[]][] = [
  [
    'Tools',
    [
      [['V'], 'Select'],
      [['Space'], 'Hand while it is held (or the middle button)'],
      [['T'], 'Text (or a double-click)'],
      [['N'], 'Sticky note'],
      [['P'], 'Pen'],
      [['E'], 'Eraser for lines and shapes'],
      [['A'], 'Arrow'],
      [['R', 'O'], 'Rectangle, ellipse'],
      [['F'], 'Frame'],
      [['I'], 'Picture (or drop or paste one)'],
    ],
  ],
  [
    'Edit',
    [
      [['Shift+click'], 'Pick one more'],
      [['Alt+drag'], 'Move a copy'],
      [['Enter'], 'Write in it'],
      [['Ctrl+D'], 'Duplicate'],
      [['Del'], 'Delete'],
      [['Arrows'], 'Move (Shift: 10 steps)'],
      [['Ctrl+Z', 'Ctrl+Y'], 'Undo, redo'],
      [['Ctrl+C', 'Ctrl+X', 'Ctrl+V'], 'Copy, cut, paste'],
      [['Ctrl+G', 'Ctrl+Shift+G'], 'Group, ungroup'],
      [['Ctrl+Shift+L'], 'Lock, unlock'],
      [['Ctrl+]', 'Ctrl+['], 'To the front, to the back'],
      [['Ctrl+Shift+.', 'Ctrl+Shift+,'], 'Text larger, smaller'],
    ],
  ],
  [
    'Pictures',
    [
      [['Drag a corner'], 'Resize (Shift: freely)'],
      [['Drag past a corner'], 'Turn (Shift: in steps)'],
      [['X'], 'Crop (or a double-click)'],
      [['Shift+H', 'Shift+V'], 'Flip'],
      [['G'], 'Greyscale'],
      [['Ctrl+Shift+C'], 'Copy the picture'],
    ],
  ],
  [
    'Align',
    [
      [['Alt+A', 'Alt+D'], 'Left, right'],
      [['Alt+W', 'Alt+S'], 'Top, bottom'],
      [['Alt+H', 'Alt+V'], 'Centre, middle'],
    ],
  ],
  [
    'View',
    [
      [['Wheel'], 'Zoom at the pointer'],
      [['+', '−'], 'Zoom in, out'],
      [['1'], '100%'],
      [['Z'], 'Fit all, or what is picked'],
      [['←', '→'], 'Next frame (nothing picked)'],
      [['Tab'], 'Only the canvas'],
      [['Ctrl+L'], 'Lock a canvas that has a lock'],
      [['H', 'F1'], 'This list'],
    ],
  ],
];

/** The keys of the canvas (H, F1, or the button at the end of the zoom bar). */
export function Keys({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keys" wide onClose={onClose}>
      <div className="cv-keys">
        {SECTIONS.map(([title, rows]) => (
          <section key={title}>
            <h4>{title}</h4>
            <dl>
              {rows.map(([keys, what]) => (
                <Fragment key={what}>
                  <dt>
                    {keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </dt>
                  <dd>{what}</dd>
                </Fragment>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
