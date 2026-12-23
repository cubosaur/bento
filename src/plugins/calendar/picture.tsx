import { Bar, times, type Ink } from '../../components/PagePicture';

/** Day, top, height, colour. */
const EVENTS: [number, number, number, Ink][] = [
  [0, 25, 11, 'violet'],
  [0, 58, 20, 'orange'],
  [1, 40, 26, 'blue'],
  [2, 25, 11, 'violet'],
  [2, 42, 34, 'violet'],
  [3, 34, 16, 'yellow'],
  [3, 62, 24, 'blue'],
  [4, 25, 38, 'violet'],
  [5, 44, 22, 'green'],
  [6, 52, 36, 'green'],
];

/** A week with its events. */
export function Picture() {
  return (
    <>
      {times(7, (i) => (
        <>
          <Bar x={13 + i * 20.5} y={10} w={10} c={i === 2 ? 'green' : 'dim'} />
          {i > 0 && <Bar x={7.6 + i * 20.5} y={19} w={0.9} h={81} c="ground" />}
        </>
      ))}
      {EVENTS.map(([day, y, h, c]) => (
        <g key={`${day}-${y}`}>
          <Bar x={10 + day * 20.5} y={y} w={16.5} h={h} r={3.4} c={c} o={0.5} />
          <Bar x={12 + day * 20.5} y={y + 2.4} w={2} h={h - 4.8} r={1} c={c} />
        </g>
      ))}
    </>
  );
}
