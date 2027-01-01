import Link from 'next/link';
import { notFound } from 'next/navigation';
import { seeds } from '../../../seeds';

const find = async params => seeds[(await params).id] ?? notFound();
export const dynamic = 'force-dynamic';
export const generateMetadata = async ({ params }) => ({ title: await find(params) });

export default async function Page({ params }) {
  const name = await find(params), { id } = await params;
  return <><h1>{name}, full page</h1><p>Sow in spring</p><Link href={`/seeds/pick/${id}/`} prefetch={false}>Pick {name}</Link></>;
}
