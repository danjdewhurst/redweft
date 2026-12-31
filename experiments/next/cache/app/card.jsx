import { cacheLife } from 'next/cache';
import { printData, record } from './data';

export async function PrintCard({ room, slug }) {
  'use cache';
  cacheLife({ stale: 30, revalidate: 120, expire: 480 });
  record('card');
  const { caption } = await printData(slug);
  const title = slug === 'ebb' ? 'Ebb tide' : 'Flood tide';
  const place = room === 'Gallery' ? 'On the wall' : 'In the drawer';
  return <article><small>{place}</small><h2>{title}</h2><p>{caption}</p></article>;
}
