import Link from 'next/link';
import { cardFor, links, pathFor, prints } from '../data';

export const metadata = {
  alternates: links('/prints/'),
  robots: { index: true, follow: true },
};

export default function Prints() {
  return <>
    <small>Collection 01</small><h1>Sun studies</h1>
    <ol>{prints.map(print => <li key={print.slug}><Link href={pathFor(print)}>
      <img src={cardFor(print)} width="1200" height="630" alt="" />
      {print.title} →
    </Link></li>)}</ol>
  </>;
}
