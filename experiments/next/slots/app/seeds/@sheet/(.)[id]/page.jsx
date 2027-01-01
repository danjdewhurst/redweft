import Link from 'next/link';
import { notFound } from 'next/navigation';
import { seeds } from '../../../../seeds';
import { Sheet } from './sheet';

export default async function Page({ params }) {
  const { id } = await params, name = seeds[id] ?? notFound(), other = id === 'poppy' ? 'lupin' : 'poppy';
  return <Sheet key={id}><h2>{name}</h2><p>Sow in spring</p><Link href={`/seeds/${other}/`} prefetch={false}>See {seeds[other]}</Link><Link href={`/seeds/pick/${id}/`} prefetch={false}>Pick {name}</Link></Sheet>;
}
