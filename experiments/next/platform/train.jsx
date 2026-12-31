import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';

export default async function Train({ params }) {
  if ((await params).number !== '8') notFound();
  const ticket = (await cookies()).get('seat');
  return <>
    <h1>Train 08</h1>
    <p className="destination">{ticket?.value === 'elm' ? 'Window 16' : 'Open seating'}</p>
    <p>10:20 · Platform 2</p>
  </>;
}
