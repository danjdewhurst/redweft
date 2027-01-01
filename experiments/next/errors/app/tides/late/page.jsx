import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { until } from '../../../facts';

async function Tide() {
  await connection();
  await until('release');
  notFound();
}

export default function Page() {
  return <><h1>Tides</h1><Suspense fallback={<p>Waiting for the tide</p>}><Tide /></Suspense></>;
}
