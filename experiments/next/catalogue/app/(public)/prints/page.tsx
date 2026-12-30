import Link from 'next/link';
import { path, prints } from './prints';

export default function Listing() {
  return (
    <>
      <h1>Tidal studies</h1>
      <ol>
        {prints.map(({ slug, title }) =>
          <li key={slug}><Link href={path(slug)}>{title}</Link></li>
        )}
      </ol>
    </>
  );
}
