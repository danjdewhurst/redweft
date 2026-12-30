import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { draftMode } from 'next/headers';
import { notFound } from 'next/navigation';
import { prints } from './routes.mjs';

export async function print(slug, heading) {
  if (!prints.includes(slug)) notFound();
  if ((await draftMode()).isEnabled) return <><h1>{heading}</h1><p>Proof</p></>;

  const base = join(process.cwd(), 'state', slug);
  const { caption, hold, fail } = JSON.parse(readFileSync(base + '.json', 'utf8'));
  // Record an actual render, including a render that later fails. Keep a
  // snapshot of the old caption while a second process invalidates the page.
  if (process.env.PRINT_WORKER) {
    appendFileSync(base + '.events', process.env.PRINT_WORKER + ' ' + caption + '\n');
    for (let n = 0; hold && !existsSync(base + '.release'); n++) {
      if (n === 600) throw Error('Fixture did not release the print');
      await delay(50);
    }
    if (fail) throw Error('Synthetic print lookup failed');
  }
  return <><h1>{heading}</h1><p>{caption}</p></>;
}
