import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cardFor, find, links, pathFor, prints } from '../../data';

export async function generateMetadata({ params }, parent) {
  const print = find((await params).slug);
  if (!print) notFound();
  const path = pathFor(print);
  // Choose one image explicitly to test precedence over the local file.
  const image = { url: cardFor(print) + '?proof=1', alt: 'Proof · ' + print.alt,
    type: 'image/png', width: 1200, height: 630 };
  return {
    title: print.absolute ? { absolute: print.title } : print.title,
    description: print.description,
    alternates: print.absolute ? { canonical: path } : links(path),
    robots: { index: true, follow: !print.absolute },
    openGraph: {
      siteName: (await parent).openGraph.siteName, type: 'article', url: path, title: print.title,
      ...(print.absolute && { images: [image] }),
    },
    ...(print.absolute && { icons: { icon: '/icon.svg' } }),
  };
}

export default async function Print({ params }) {
  const print = find((await params).slug);
  if (!print) notFound();
  const other = prints.find(item => item !== print);
  return <article>
    <img src={cardFor(print)} width="1200" height="630" alt={print.alt} />
    <section><small>Sun studies / 0{prints.indexOf(print) + 1}</small>
      <h1>{print.title}</h1><p>{print.description}</p>
      <Link href={pathFor(other)}>{other.title} →</Link></section>
  </article>;
}
