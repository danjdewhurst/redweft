import { headers } from 'next/headers';

export default async function Lock() {
  const isLive = (await headers()).has('host');
  return <h1>{isLive ? 'Sea Lock' : 'No sailing'}</h1>;
}
