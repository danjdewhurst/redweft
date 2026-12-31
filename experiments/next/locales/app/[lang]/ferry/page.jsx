import { Suspense } from 'react';
import { Journal, metadataFor } from '../../journal';

export async function generateMetadata({ params }) {
  return metadataFor((await params).lang, '/ferry/');
}

async function Departure({ lang, searchParams }) {
  const params = await searchParams;
  const { trip } = params;
  const late = (Array.isArray(trip) ? trip[0] : trip) === 'late';
  const query = new URLSearchParams();
  for (const [key, values] of Object.entries(params)) {
    for (const value of [values].flat()) query.append(key, value);
  }
  return <Journal lang={lang} ferry late={late} search={query.size ? '?' + query : ''} />;
}

export default async function Ferry({ params, searchParams }) {
  const { lang } = await params;
  const departure = <Departure lang={lang} searchParams={searchParams} />;
  if (process.env.JOURNAL_CACHE !== '1') return departure;
  return <Suspense fallback={<p>{lang === 'fr' ? 'Horaires…' : 'Timetable…'}</p>}>
    {departure}
  </Suspense>;
}
