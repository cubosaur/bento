import { Bar, Dot, Line, Ring, times } from '../../components/PagePicture';

/** Sticky notes and shapes on the dots. */
export function Picture() {
  return (
    <>
      {times(60, (i) => (
        <Dot x={11 + (i % 10) * 15.4} y={10 + Math.floor(i / 10) * 16} r={0.9} c="edge" />
      ))}
      <Bar x={16} y={16} w={31} h={31} r={2} c="yellow" />
      <Bar x={53} y={30} w={31} h={31} r={2} c="blue" />
      <Bar x={22} y={54} w={31} h={31} r={2} c="orange" />
      <Line d="M87 45c8 0 6-14 14-14" />
      <Line d="M106 20h36a3 3 0 013 3v15a3 3 0 01-3 3h-36a3 3 0 01-3-3V23a3 3 0 013-3z" c="green" />
      <Line d="M124 44v12" />
      <Ring x={124} y={71} r={12} w={2.2} c="violet" />
    </>
  );
}
