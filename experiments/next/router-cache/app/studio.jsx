import { readFileSync, writeFileSync } from 'node:fs';
import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import Study from './study';

// Two synthetic accounts, local to this disposable comparison.
async function account() {
  const id = (await cookies()).get('studio')?.value;
  return id === 'one' ? 'Iris' : id === 'two' ? 'Jay' : 'Signed out';
}

async function revise() {
  'use server';
  if (await account() !== 'Iris') throw Error('Editor required');
  writeFileSync('edition.txt', 'Second edition');
  revalidatePath('/ebb/');
}

async function switchAccount() {
  'use server';
  if (await account() !== 'Iris') throw Error('Editor required');
  const jar = await cookies();
  jar.set('studio', 'two', { httpOnly: true, sameSite: 'lax' });
}

async function signOut() {
  'use server';
  const jar = await cookies();
  jar.delete('studio');
}

async function Workspace({ title }) {
  const user = await account();
  const edition = readFileSync('edition.txt', 'utf8');
  return (
    <Study title={title} detail={user + ' · ' + edition}>
      {user === 'Iris' && <>
        <form action={revise}><button>Revise Ebb</button></form>
        <form action={switchAccount}><button>Switch account</button></form>
      </>}
      {user !== 'Signed out' && <form action={signOut}><button>Sign out</button></form>}
    </Study>
  );
}

export default function Studio({ title }) {
  return (
    <Suspense fallback={<p role="status">Opening the studio…</p>}>
      <Workspace title={title} />
    </Suspense>
  );
}
