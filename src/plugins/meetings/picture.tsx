import { Bar, times } from '../../components/PagePicture';

/** The notes of three meetings. */
export function Picture() {
  return times(3, (i) => (
    <>
      <Bar x={10} y={10 + i * 28} w={140} h={24} r={6} c="ground" />
      <Bar x={14.5} y={14.5 + i * 28} w={2.4} h={15} c={i === 1 ? 'orange' : 'violet'} />
      <Bar x={22} y={15 + i * 28} w={[46, 58, 38][i]} c="dim" />
      <Bar x={129} y={15 + i * 28} w={15} />
      <Bar x={22} y={24.5 + i * 28} w={[84, 66, 92][i]} />
    </>
  ));
}
