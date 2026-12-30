import type { ReactNode } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import { stations } from '../store';
import Notebook from './notebook';

export default async function Stations({ children }: { children: ReactNode }) {
  await connection();
  const rows = await stations();
  return (
    <>
      <nav aria-label="Stations">
        {rows.map(row => <Link key={row.slug} href={'/stations/' + row.slug}>{row.title}</Link>)}
      </nav>
      <Notebook />
      {children}
    </>
  );
}
