import { headers } from 'next/headers';
import { Suspense } from 'react';

async function Preview() {
  const personal = (await headers()).get('x-fixture') === 'personal';
  return <><h1>Ebb tide</h1><p>{personal ? 'Personal' : 'Anonymous'}</p></>;
}

export default function Page() {
  return <Suspense fallback={null}><Preview /></Suspense>;
}
