import { appendFileSync, readFileSync } from 'node:fs';
import { notFound } from 'next/navigation';

export const revalidate = 3600;
export function generateStaticParams() { return []; }

export default async function Reading({ params }) {
  if ((await params).station !== '7') notFound();
  const level = readFileSync('reading', 'utf8');
  appendFileSync('renders', level + '\n');
  return <><h1>Published level</h1><output>{level + ' cm'}</output><a href="/desk/">Gauge desk</a></>;
}
