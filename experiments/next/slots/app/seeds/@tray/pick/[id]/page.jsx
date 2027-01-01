import { notFound } from 'next/navigation';
import { seeds } from '../../../../../seeds';

const find = async params => seeds[(await params).id] ?? notFound();
export const dynamic = 'force-dynamic';
export const generateMetadata = async ({ params }) => ({ title: 'Picked ' + await find(params) });

export default async function Page({ params }) {
  return <><p>{await find(params)} picked</p><label>Grams <input autoComplete="off" /></label></>;
}
