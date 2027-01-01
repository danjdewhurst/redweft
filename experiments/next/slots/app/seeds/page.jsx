import Link from 'next/link';
import { seeds } from '../../seeds';

export const metadata = { title: 'Seeds' };

export default function Page() {
  return <><h1>Seeds</h1><label>Find <input autoComplete="off" /></label><ul>{Object.entries(seeds).map(([id, name]) => <li key={id}>
    <Link href={`/seeds/${id}/`} prefetch={false}>{name}</Link> <Link href={`/seeds/pick/${id}/`} prefetch={false}>Pick {name}</Link></li>)}</ul></>;
}
