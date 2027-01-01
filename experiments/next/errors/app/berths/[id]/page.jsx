import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { fail } from '../../../facts';

export default async function Page({ params }) {
  await connection();
  const { id } = await params;
  if (id !== '7' && id !== '12') notFound();
  if (id === '12') fail('broken');
  return <h1>Berth {id}</h1>;
}
