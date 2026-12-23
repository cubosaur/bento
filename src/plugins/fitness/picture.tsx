import { Bar, Line, times } from '../../components/PagePicture';

const NIGHTS = [9, 15, 11, 18, 8, 14, 19];

/** Four cards with their charts. */
export function Picture() {
  return (
    <>
      {times(4, (i) => (
        <>
          <Bar x={10 + (i % 2) * 73} y={10 + (i >> 1) * 42} w={67} h={38} r={6} c="ground" />
          <Bar x={16 + (i % 2) * 73} y={15.5 + (i >> 1) * 42} w={[20, 16, 24, 18][i]} c="dim" />
        </>
      ))}
      {NIGHTS.map((h, i) => (
        <Bar key={i} x={16 + i * 8} y={43 - h} w={5.6} h={h} c="violet" />
      ))}
      <Line d="M89 39l9-7 8 5 9-13 9 10 9-4 10-7" c="red" />
      <Line d="M16 81c10-15 18-12 26-6s16 7 28-8" c="blue" />
      <Bar x={89} y={71} w={55} h={7} r={3.5} c="edge" />
      <Bar x={89} y={71} w={37} h={7} r={3.5} c="green" />
    </>
  );
}
