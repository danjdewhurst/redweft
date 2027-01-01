import Link from 'next/link';

export const metadata = { title: 'Map' };

export default function Map() {
  return <><header><label>Notes <input autoComplete="off" /></label></header><main><h1>Map of the house</h1><Link href="/beds/north/">North bed</Link></main></>;
}
