import { Bar, Line, Ring, times } from '../../components/PagePicture';

/** The rings of the week, and the cards of the routines. */
export function Picture() {
  return (
    <>
      {times(7, (i) => (
        <Ring x={20 + i * 20} y={20} r={7} w={2.8} c={i < 2 ? 'green' : 'edge'} />
      ))}
      <Line d="M60 13a7 7 0 11-7 7" c="green" w={2.8} />
      {times(6, (i) => {
        const x = 10 + (i % 3) * 48;
        const y = 36 + Math.floor(i / 3) * 29;
        return (
          <>
            <Bar x={x} y={y} w={44} h={25} r={6} c="ground" />
            <Ring x={x + 11} y={y + 12.5} r={5} w={2.4} c={(['green', 'edge', 'green', 'orange', 'orange', 'blue'] as const)[i]} />
            <Bar x={x + 21} y={y + 7.4} w={[18, 15, 17, 14, 18, 16][i]} c="dim" />
            <Bar x={x + 21} y={y + 14.8} w={12} />
          </>
        );
      })}
    </>
  );
}
