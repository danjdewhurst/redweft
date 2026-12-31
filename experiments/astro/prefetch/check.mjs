import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';
import { serve } from '../navigation/host.mjs';
import { trace } from '../../prefetch/trace.mjs';

const [target] = process.argv.slice(2);
if (process.argv.length !== 3 || !['baseline', 'upgrade'].includes(target)) {
  console.error('usage  node prefetch/check.mjs baseline|upgrade');
  process.exit(2);
}

await compare({ source: 'prefetch', target }, async ({ pin, work, browser, astro }) => {
  mkdirSync(join(work, 'public'));
  copyFileSync(join(import.meta.dirname, '../../prefetch/departures.css'), join(work, 'public/departures.css'));
  astro();
  await serve(join(work, 'dist'), async ({ origin }) => {
    const normal = await trace(browser, origin, pin);
    const saver = await trace(browser, origin, pin, true);
    console.log(JSON.stringify({ version: 1, pin, normal, saver }));
  });
});
