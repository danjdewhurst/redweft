import { cacheLife, cacheTag } from 'next/cache';
import { print } from '../fixture';
import { routes } from '../routes.mjs';

export const generateStaticParams = routes;

async function cachedPrint(slug) {
  'use cache';
  cacheLife({ stale: 300, revalidate: 3, expire: slug === 'crash' ? 300 : 3600 });
  cacheTag('print-' + slug);
  return print(slug, 'Ebb tide');
}

export default async function Page({ params }) {
  return cachedPrint((await params).slug);
}
