import { Suspense } from 'react';
import { cacheLife, cacheTag } from 'next/cache';
import { cookies, headers } from 'next/headers';
import { connection } from 'next/server';
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

async function stockParagraph() {
  'use cache';
  cacheLife({ stale: 0, revalidate: 300, expire: 3600 });
  cacheTag('stock');
  appendFileSync('observed.txt', 'stock\n');
  const count = Number(readFileSync('stock.txt', 'utf8'));
  return <p>{count + ' prints available'}</p>;
}

async function Stock() {
  await connection();
  const fault = (await headers()).get('x-fault') === 'stock';
  await wait(450);
  try {
    if (fault) throw new Error('Fixture supplier offline');
    return await stockParagraph();
  } catch {
    return <p role="alert">Stock unavailable</p>;
  }
}

async function Basket() {
  const basket = (await cookies()).get('basket')?.value;
  const cancelledProbe = (await headers()).get('x-probe') === 'cancel';
  await wait(900);
  // Count only this probe. Other delayed renders can finish in the same window.
  appendFileSync('observed.txt', cancelledProbe ? 'cancel\n' : 'basket\n');
  const quantity = basket === 'elm' ? 2 : basket === 'ash' ? 5 : 0;
  return <p>{'In your basket · ' + quantity}</p>;
}

export default function Sheet() {
  return <main>
    <header>Tidemark Press <a href="#edition">Edition details</a></header>
    <p className="series">Field prints · No. 06</p><h1>Salt marsh</h1>
    <p id="edition" tabIndex={-1}>Two-colour woodcut on cotton paper</p>
    <Suspense fallback={<p>Checking stock…</p>}><Stock /></Suspense>
    <Suspense fallback={<p>Opening basket…</p>}><Basket /></Suspense>
  </main>;
}
