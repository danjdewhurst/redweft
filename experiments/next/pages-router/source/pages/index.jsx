import Head from 'next/head';
import Link from 'next/link';
import { house } from '../house.js';

export default function Start({ ferns }) {
  return <><Head><title>Start</title></Head><h1>Ferns under glass</h1><ul>
    {Object.entries(ferns).map(([id, name]) => <li key={id}><Link href={`/ferns/${id}/`} prefetch={false}>{name}</Link></li>)}
    <li><Link href="/ferns/none/" prefetch={false}>Retired fern</Link></li>
    <li><Link href="/walks/pond/" prefetch={false}>Pond walk</Link></li>
    <li><Link href="/broken/" prefetch={false}>Broken page</Link></li>
  </ul></>;
}

export const getStaticProps = async () => ({ props: { ferns: (await house('index')).ferns } });
