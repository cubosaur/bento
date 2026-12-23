import { Bar, times } from '../../components/PagePicture';

/** A month, and the numbers next to it. */
export function Picture() {
  return (
    <>
      {times(35, (i) => {
        const c = i > 8 && i < 13 ? 'red' : i === 4 || i === 22 ? 'violet' : 'ground';
        return <Bar x={11 + (i % 7) * 13.8} y={10 + Math.floor(i / 7) * 16.4} w={12} h={14.4} r={3.4} c={c} o={c === 'ground' ? undefined : 0.75} />;
      })}
      {times(3, (i) => (
        <>
          <Bar x={117} y={14 + i * 26} w={18} />
          <Bar x={117} y={22 + i * 26} w={[32, 22, 27][i]} h={6} c="dim" />
        </>
      ))}
    </>
  );
}
