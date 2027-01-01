import { notFound } from 'next/navigation';
import { fail, is } from '../../../facts';

// The first request renders the page. Next.js then saves it.
export const revalidate = 3600;
export const generateStaticParams = () => [];

export default async function Page({ params }) {
  const { id } = await params;
  if (id === 'new' && !is('new-list')) notFound();
  fail('broken');
  return <h1>List {id}</h1>;
}
