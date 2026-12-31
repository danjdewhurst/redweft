import { Suspense } from 'react';
import { connection } from 'next/server';
import { setTimeout as wait } from 'node:timers/promises';

async function Signal() {
  await wait(450);
  return <p>Platform 2 confirmed</p>;
}

export default async function Board() {
  await connection();
  return <><h1>Live board</h1><Suspense fallback={<p>Checking platform…</p>}><Signal /></Suspense></>;
}
