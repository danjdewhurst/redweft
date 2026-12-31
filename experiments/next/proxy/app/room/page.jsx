import { headers } from 'next/headers';
import Link from 'next/link';

export default async function Room() {
  const office = (await headers()).get('x-office');
  return <main><div aria-hidden="true" /><h1>Press room</h1><p>{office === 'evening' ? 'Evening shift' : 'Morning shift'}</p>
    <Link prefetch={false} href="/">Return to Mill Street</Link>
  </main>;
}
