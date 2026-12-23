import { Bar, Line, times } from '../../components/PagePicture';

/** The dashed card for a new one, and the ones that are there. */
export function Picture() {
  return (
    <>
      <Line d="M16 10h128a6 6 0 016 6v4a6 6 0 01-6 6H16a6 6 0 01-6-6v-4a6 6 0 016-6z" c="line" w={1.4} dash="3.4 3.4" />
      <Bar x={66} y={16.2} w={28} />
      {times(4, (i) => {
        const x = 10 + (i % 2) * 73;
        const y = 34 + (i >> 1) * 30;
        return (
          <>
            <Bar x={x} y={y} w={67} h={25} r={6} c="ground" />
            <Bar x={x + 4.5} y={y + 4.5} w={2.4} h={16} c={(['green', 'violet', 'yellow', 'blue'] as const)[i]} />
            <Bar x={x + 12} y={y + 5.5} w={[42, 34, 38, 44][i]} c="dim" />
            <Bar x={x + 12} y={y + 14.5} w={[30, 40, 26, 34][i]} />
          </>
        );
      })}
    </>
  );
}
