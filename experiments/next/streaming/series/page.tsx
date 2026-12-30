import Link from 'next/link';
import { connection } from 'next/server';
import { Suspense } from 'react';

async function Print({ delay, name }: { delay: number; name: string }) {
  await connection();
  await new Promise(resolve => setTimeout(resolve, delay));
  return <p>{name}</p>;
}

async function Stock() {
  await connection();
  try {
    await new Promise((_, reject) => setTimeout(() => reject(Error('fixture')), 1200));
    return <p>In stock</p>;
  } catch {
    return <p role="alert">Stock unavailable</p>;
  }
}

export default function Series() {
  return (
    <>
      <h1>Tidal studies</h1>
      <nav><Link href="/" prefetch={false}>Catalogue</Link></nav>
      <Suspense fallback={<p role="status">Loading ebb…</p>}>
        <Print delay={1800} name="Ebb tide · Étude" />
      </Suspense>
      <Suspense fallback={<p role="status">Checking stock…</p>}>
        <Stock />
      </Suspense>
      <Suspense fallback={<p role="status">Loading flood…</p>}>
        <Print delay={600} name="Flood tide · Étude" />
      </Suspense>
    </>
  );
}
