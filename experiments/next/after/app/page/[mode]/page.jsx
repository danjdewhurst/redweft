import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { after, connection } from 'next/server';
import { job } from '../../../work';

async function Bell() {
  while (!existsSync('ring')) await delay(10);
  return <output>The bell rang</output>;
}

export default async function Page({ params }) {
  await connection();
  const { mode } = await params;
  after(() => job(mode));
  if (mode === 'missing') notFound();
  if (mode === 'moved') redirect('/page/ok/');
  if (mode === 'broken') throw Error('Bell tower closed');
  return <><h1>Night bells</h1>{mode === 'stream' && <Suspense fallback={<p>Waiting for the bell</p>}><Bell /></Suspense>}</>;
}
