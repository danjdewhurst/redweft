import { appendFileSync, readFileSync } from 'node:fs';
import { cacheLife, cacheTag } from 'next/cache';

// Count real calls, including a provider that is about to fail. No headers,
// response bodies or private values appear in the event log.
export function record(event) {
  appendFileSync('calls', event + '\n');
}

export function source() {
  return JSON.parse(readFileSync('prints.json', 'utf8'));
}

export async function printData(slug) {
  'use cache';
  cacheLife({ stale: 60, revalidate: 240, expire: 600 });
  cacheTag('print-' + slug);
  const caption = source()[slug];
  record('data');
  if (!caption) throw Error('Synthetic lookup failed');
  return { caption };
}
