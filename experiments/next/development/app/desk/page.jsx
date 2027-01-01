import Frame from '../Frame';

export default async function Page({ searchParams }) {
  const { shift } = await searchParams;
  return <Frame title="Desk"><p>{shift === 'late' ? 'Evening shift' : 'Morning shift'}</p></Frame>;
}
