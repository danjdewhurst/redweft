import { unstable_cache } from 'next/cache';
import { print } from '../fixture';
import { routes } from '../routes.mjs';

export const revalidate = 3;
export const generateStaticParams = routes;

export default async function Page({ params }) {
  const { slug } = await params;
  const heading = await unstable_cache(async () => 'Ebb tide', ['heading', slug], {
    tags: ['print-' + slug],
  })();
  return print(slug, heading);
}
