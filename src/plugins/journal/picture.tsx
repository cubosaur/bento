import { Bar, Dot, times } from '../../components/PagePicture';

/** The days of the week over a text. */
export function Picture() {
  return (
    <>
      <Bar x={51.5} y={8} w={17} h={17} r={4.5} c="edge" />
      {times(7, (i) => (
        <>
          <Bar x={16 + i * 20} y={12} w={8} c={i === 2 ? 'green' : 'dim'} />
          {i < 3 && <Dot x={20 + i * 20} y={20.6} r={1.6} />}
        </>
      ))}
      <Bar x={28} y={36} w={48} h={5} c="dim" />
      {[104, 98, 102, 62, 100].map((w, i) => (
        <Bar key={i} x={28} y={49 + i * 9.4} w={w} />
      ))}
    </>
  );
}
