import { Suspense } from 'react';
import { connection } from 'next/server';
import { fail, until } from '../../facts';

async function Tide() {
  await connection();
  await until('release');
  fail('broken');
  return <p>High water at 06:40</p>;
}

export default function Page() {
  return <><h1>Tides</h1><Suspense fallback={<p>Waiting for the tide</p>}><Tide /></Suspense></>;
}
