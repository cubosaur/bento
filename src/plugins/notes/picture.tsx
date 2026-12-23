import { Bar, Ring, times, type Ink } from '../../components/PagePicture';

const ROWS: [Ink, Ink][] = [
  ['violet', 'blue'],
  ['yellow', 'violet'],
  ['green', 'violet'],
];

/** The days with their tasks, and the cards of the weekly notes. */
export function Picture() {
  return (
    <>
      {times(3, (i) => (
        <>
          <Bar x={10} y={14 + i * 28} w={11} c={i === 1 ? 'green' : 'dim'} />
          {ROWS[i].map((c, k) => (
            <g key={k}>
              <Ring x={32} y={15.8 + i * 28 + k * 11} r={3} c={c} />
              <Bar x={40} y={14 + i * 28 + k * 11} w={[38, 28, 34, 40, 26, 36][i * 2 + k]} />
            </g>
          ))}
        </>
      ))}
      {(['blue', 'orange'] as const).map((c, i) => (
        <g key={c}>
          <Bar x={90} y={10 + i * 42} w={61} h={38} r={6} c={c} o={0.22} />
          <Bar x={95} y={16 + i * 42} w={2.4} h={26} c={c} />
          <Bar x={102} y={17 + i * 42} w={24} c="dim" />
          <Bar x={102} y={26 + i * 42} w={40 - i * 6} />
          <Bar x={102} y={34 + i * 42} w={32 + i * 6} />
        </g>
      ))}
    </>
  );
}
