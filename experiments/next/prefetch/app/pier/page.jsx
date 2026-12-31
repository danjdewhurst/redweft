import { headers } from 'next/headers';

export default async function Pier() {
  const isLive = (await headers()).has('host');
  return <h1>{isLive ? 'West Pier' : 'No sailing'}</h1>;
}
