import Link from 'next/link';

export const metadata = { title: { absolute: 'Print not found' } };

export default function Missing() {
  return <><small>404</small><h1>Print not found</h1><Link href="/prints/">Browse the prints →</Link></>;
}
