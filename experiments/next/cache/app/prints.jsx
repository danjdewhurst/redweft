import { Suspense } from 'react';
import { cacheLife } from 'next/cache';
import { headers } from 'next/headers';
import { PrintCard } from './card';
import { record } from './data';

async function viewer() {
  'use cache: private';
  cacheLife({ stale: 30, revalidate: 120, expire: 480 });
  const reader = (await headers()).get('x-reader') === 'Ada' ? 'Ada' : 'Guest';
  record('viewer');
  return reader;
}

async function Visit({ room }) {
  const request = await headers();
  const slug = request.get('x-print') === 'flood' ? 'flood' : 'ebb';
  const [reader, again] = await Promise.all([viewer(), viewer()]);
  if (reader !== again) throw Error('Inconsistent reader');
  const number = request.get('x-visit') ?? '1';
  return <>
    <Suspense fallback={<p>Unavailable</p>}><PrintCard room={room} slug={slug} /></Suspense>
    <aside>{reader + ' · visit ' + number}</aside>
  </>;
}

export function Prints({ room }) {
  return <main>
    <h1>{room}</h1>
    <Suspense fallback={<p><noscript>Enable JavaScript to see the print details.</noscript></p>}>
      <Visit room={room} />
    </Suspense>
    {room === 'Gallery' ? <a href="/desk/">Desk</a> : <a href="/gallery/">Gallery</a>}
  </main>;
}
