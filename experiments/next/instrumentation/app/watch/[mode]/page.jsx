import { existsSync, appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { notFound } from 'next/navigation';

async function Reading({ mode }) {
  const end = Date.now() + 15_000;
  while (!existsSync('release-' + mode)) {
    if (Date.now() >= end) throw Error('Gauge timed out');
    await delay(10);
  }
  appendFileSync('completed', mode + '\n');
  if (mode === 'fail') throw Error('Gauge reading unavailable');
  return <output>Live level 140 cm</output>;
}

export default async function Watch({ params }) {
  await connection();
  const { mode } = await params;
  if (!['fail', 'cancel', 'ready'].includes(mode)) notFound();
  return <><h1>Live level</h1><Suspense fallback={<p role="status">Waiting for gauge</p>}>
    <Reading mode={mode} />
  </Suspense></>;
}
