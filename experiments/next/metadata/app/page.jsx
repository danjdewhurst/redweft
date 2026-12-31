import Link from 'next/link';
import { cardFor, description, prints } from './data';

export const metadata = {
  alternates: { canonical: '/' },
  robots: { index: true, follow: true },
  openGraph: { type: 'website', url: '/', siteName: 'Light Index' },
};

export default function Home() {
  return <article>
    <img src={cardFor(prints[0])} width="1200" height="630" alt={prints[0].alt} />
    <section><small>Print studio</small><h1>Light Index</h1><p>{description}</p>
      <Link href="/prints/">Browse the prints →</Link></section>
  </article>;
}
