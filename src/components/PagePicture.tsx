import { Fragment, type ReactNode } from 'react';
import type { Plugin } from '../lib/plugins';
import { Icon } from './Icon';

/* A small drawing of the page of a plugin (`picture` of lib/plugins.tsx), 160 x 100: what a new tab
 * shows with "Pages" (views/NewTab.tsx). It is always the same and never has data in it. The parts
 * here draw it: few and thick, since it is also shown as small as a stamp. */

const INKS = {
  line: '--g55',
  dim: '--g7a',
  ground: '--g2c',
  edge: '--g44',
  green: '--brand',
  blue: '--cs-month',
  orange: '--cs-week',
  violet: '--migraine',
  yellow: '--ink-yellow',
  red: '--period',
} as const;
export type Ink = keyof typeof INKS;
export const ink = (c: Ink): string => `var(${INKS[c]})`;

/** A line of text, a card, a block. */
export const Bar = ({ x, y, w, h = 3.6, c = 'line', r = Math.min(1.8, h / 2), o }: { x: number; y: number; w: number; h?: number; c?: Ink; r?: number; o?: number }) => <rect x={x} y={y} width={w} height={h} rx={r} fill={ink(c)} opacity={o} />;
export const Dot = ({ x, y, r, c = 'dim' }: { x: number; y: number; r: number; c?: Ink }) => <circle cx={x} cy={y} r={r} fill={ink(c)} />;
export const Ring = ({ x, y, r, c = 'edge', w = 1.8 }: { x: number; y: number; r: number; c?: Ink; w?: number }) => <circle cx={x} cy={y} r={r} fill="none" stroke={ink(c)} strokeWidth={w} />;
export const Line = ({ d, c = 'dim', w = 2.2, dash }: { d: string; c?: Ink; w?: number; dash?: string }) => <path d={d} fill="none" stroke={ink(c)} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dash} />;
export const times = (n: number, draw: (i: number) => ReactNode): ReactNode => Array.from({ length: n }, (_, i) => <Fragment key={i}>{draw(i)}</Fragment>);

/** The picture of a plugin; one without a drawing shows its icon. */
export function PagePicture({ of: { picture: Drawing, icon } }: { of: Plugin }) {
  return (
    <span className="page-pic" aria-hidden="true">
      {Drawing ? (
        <svg viewBox="0 0 160 100">
          <Drawing />
        </svg>
      ) : (
        <Icon name={icon} size={28} />
      )}
    </span>
  );
}
