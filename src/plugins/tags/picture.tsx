import { Bar, Dot, times } from '../../components/PagePicture';

/** Three categories with their tags. */
export function Picture() {
  return times(3, (i) => {
    const c = (['violet', 'green', 'orange'] as const)[i];
    const y = 10 + i * 28;
    return (
      <>
        <Bar x={10} y={y} w={140} h={24} r={6} c={c} o={0.17} />
        <Bar x={14.5} y={y + 4.5} w={2.4} h={15} c={c} />
        <Bar x={22} y={y + 4.5} w={[30, 40, 26][i]} c="dim" />
        {times(4 - i, (k) => (
          <>
            <Bar x={22 + k * 31} y={y + 11.8} w={28} h={8} r={4} c="edge" />
            <Dot x={26.6 + k * 31} y={y + 15.8} r={2} c={c} />
            <Bar x={31 + k * 31} y={y + 14.4} w={14} h={2.8} c="dim" />
          </>
        ))}
      </>
    );
  });
}
