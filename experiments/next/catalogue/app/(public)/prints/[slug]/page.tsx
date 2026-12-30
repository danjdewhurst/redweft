import Link from 'next/link';
import { notFound } from 'next/navigation';
import { path, prints } from '../prints';

export function generateStaticParams() {
  return prints.map(({ slug }) => ({ slug }));
}

export const dynamicParams = false;

export default async function Detail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const print = prints.find(item => item.slug === slug);
  if (!print) notFound();
  const next = prints[(prints.indexOf(print) + 1) % prints.length];
  const low = slug === 'ebb';
  return (
    <>
      <article>
        <svg viewBox="0 0 640 280" aria-hidden="true">
          <rect width="640" height="280" fill={low ? '#edcb91' : '#98c8cb'} />
          <circle cx={low ? 450 : 174} cy="106" r="61" fill="#cd512b" />
          <path fill="#327b7e" d="M0 111 Q130 139 235 108 T462 118 L640 85 V280 H0Z" />
          <path fill="#183f48" d="M0 60 L134 122 92 137 322 177 188 206 0 195Z M640 137 L442 171 515 189 391 206 640 216Z M0 230 L352 247 640 225 V280 H0Z" />
          <path fill="none" stroke="#faf7ee" strokeWidth="4" d="M271 136h115m-73 12h112m-64 16h61m-142 43h78m-112 11h79" />
        </svg>
        <h1>{print.title}</h1>
        <p>Two impressions of the same inlet. A single carved block prints the shore, then a second pass adds the sun.</p>
      </article>
      <nav aria-label="Prints">
        <span>Tidal studies</span>
        <Link href={path(next.slug)}>{next.title} →</Link>
      </nav>
    </>
  );
}
