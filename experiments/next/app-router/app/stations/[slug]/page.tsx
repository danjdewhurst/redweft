import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { save, submit } from '../../actions';
import { stations } from '../../store';
import Editor from './editor';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ fault?: string; slow?: string; saved?: string }>;
};

async function Reading({ fault, delay }: { fault: boolean; delay: number }) {
  await new Promise(resolve => setTimeout(resolve, delay));
  if (fault) throw new Error('The station gauge is offline.');
  return <p>Water level · 1.4 m</p>;
}

async function Survey({ fault, delay }: { fault: boolean; delay: number }) {
  await new Promise(resolve => setTimeout(resolve, delay));
  return (
    <aside>
      <h2>Morning survey</h2>
      <Suspense fallback={<p role="status">Reading the gauge…</p>}>
        <Reading fault={fault} delay={delay} />
      </Suspense>
    </aside>
  );
}

export default async function Detail({ params, searchParams }: Props) {
  const [{ slug }, query, rows] = await Promise.all([params, searchParams, stations()]);
  const row = rows.find(station => station.slug === slug);
  if (!row) notFound();
  const bound = submit.bind(null, slug, row.revision);
  return (
    <>
      <h1>{row.title}</h1>
      {query.saved === '1' && <p role="status">Record saved.</p>}
      <Editor key={slug} station={row} submitAction={bound} saveAction={save} />
      <noscript><p>Enable JavaScript for live gauge readings.</p></noscript>
      <Suspense fallback={<p className="live" role="status">Opening survey…</p>}>
        <Survey fault={query.fault === 'reading'} delay={query.slow === '1' ? 1200 : 80} />
      </Suspense>
    </>
  );
}
