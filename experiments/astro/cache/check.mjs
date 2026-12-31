import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';
import { client } from './client.mjs';
import { serve } from './server.mjs';
import { visit } from './visit.mjs';

const initial = 'Reed beds';
const revised = 'South bank';

async function freshness({ pair, change, stats, native, pin }) {
  await pair('MISS', initial);
  await pair('HIT', initial);
  await change(1999, revised);
  const current = { json: native ? revised : initial };
  await pair('HIT', initial, current);
  await stats(1, native ? 3 : 1);
  await change(2000, revised, { mode: 'hold' });
  await pair(native ? 'STALE' : 'HIT', initial, current);
  await change(2001, revised, { mode: 'hold' });
  await pair('STALE', initial, current);
  await pair('STALE', initial, current);
  const renders = !native && pin === 'baseline' ? 3 : 2;
  await stats(renders, native ? 6 : renders, native ? 1 : 2 * (renders - 1));
  await change(2001, revised);
  await stats(renders, native ? 6 : renders);
  await pair('HIT', revised);
  return stats(renders, native ? 7 : renders);
}

async function failure({ pair, change, stats, native }) {
  await pair('MISS', initial);
  for (const [i, ms] of [2001, 2999, 3000, 3001].entries()) {
    await change(ms, revised, { mode: 'offline' });
    const expired = native ? ms >= 3000 : ms > 3000;
    await pair(expired ? null : 'STALE', expired ? 503 : initial, { json: native || expired ? 503 : initial });
    await stats(2 + i, 2 + i);
  }
  await change(3001, revised);
  await pair('MISS', revised);
  await pair('HIT', revised);
  await stats(6, native ? 7 : 6);
  // On the second outage, repair the source inside the stale window.
  await change(5002, 'Towpath', { mode: 'offline' });
  await pair('STALE', revised, { json: native ? 503 : revised });
  await change(5003, 'Towpath');
  await pair('STALE', revised, { json: native ? 'Towpath' : revised });
  await pair('HIT', 'Towpath');
  return stats(8, native ? 10 : 8);
}

async function variants({ pair, change, stats, native }) {
  const short = { query: '?view=short&order=late', short: true, late: true };
  const miles = { headers: { 'X-Units': 'mi' }, miles: true };
  await pair('MISS', initial);
  await pair('HIT', initial, { query: '?utm_source=guide' });
  await pair('MISS', initial, short);
  await pair('HIT', initial, { ...short, query: '?order=late&view=short' });
  await pair('MISS', initial, miles);
  await pair('HIT', initial, miles);
  await pair('HIT', initial);
  await stats(native ? 6 : 3, native ? 7 : 3);

  // Path purge removes both header variants. The query and JSON keys survive.
  await change(1, revised);
  await pair('HIT', initial, { json: native ? revised : initial });
  await change(1, revised, { purge: 'path' });
  const endpoint = { json: native ? revised : initial, jsonResult: 'HIT' };
  await pair('MISS', revised, endpoint);
  await pair('MISS', revised, { ...miles, ...endpoint });
  await pair('HIT', native ? revised : initial, short);
  await stats(native ? 9 : 5, native ? 11 : 3);

  await change(2, 'Footbridge', { purge: 'tag' });
  await pair('MISS', 'Footbridge');
  await pair('MISS', 'Footbridge', short);
  await pair('MISS', 'Footbridge', miles);
  await pair('HIT', 'Footbridge');
  return stats(native ? 12 : 8, native ? 15 : 6);
}

async function privacy({ pair, change, stats, native, forms }) {
  await pair('MISS', initial);
  await change(1, 'Denied edit', { access: 'read', purge: 'tag', status: 403 });
  await change(1, 'Invalid edit', { mode: 'bad', purge: 'tag', status: 400 });
  await pair('HIT', initial);
  await pair(null, initial, { query: '?view=mine', headers: { 'X-Test-Access': 'iris' }, reader: 'iris' });
  await change(1, revised);
  await pair('HIT', native ? revised : initial, { headers: { Cookie: 'units=mi' } });
  for (const units of ['km', 'mi', 'km']) {
    await pair(null, revised, { query: '?view=cookie', headers: { Cookie: 'units=' + units }, vary: 'Cookie', miles: units === 'mi' });
  }
  for (let i = 0; i < 2; i++) await pair(null, revised, { query: '?view=remember', setsCookie: true });
  const mine = { query: '?view=mine' };
  await pair(null, 403, mine);
  for (const reader of ['iris', 'jay']) {
    await pair(null, revised, { ...mine, headers: { 'X-Test-Access': reader }, reader });
  }
  await pair(null, 403, mine);
  if (!native) await forms();
  await pair('HIT', initial, { json: native ? revised : initial });
  // At a deliberately mixed URL, a warm public entry reaches the member
  // before Astro can call cache.set(false). No private copy may reach a guest.
  const optional = { query: '?view=optional' };
  const member = { ...optional, headers: { 'X-Test-Access': 'iris' } };
  await pair(null, revised, { ...member, reader: 'iris' });
  await pair('MISS', revised, optional);
  await pair('HIT', revised, { ...member, reader: native ? 'iris' : undefined });
  await pair('HIT', revised, optional);
  return stats(native ? 16 : 13, native ? 18 : 13);
}

async function lateEdit({ pair, change, stats, native }) {
  await pair('MISS', initial);
  await change(2001, 'Delayed', { mode: 'hold' });
  await pair('STALE', initial, { json: native ? 'Delayed' : initial });
  await stats(2, 2, native ? 1 : 2);
  await change(2001, revised, { purge: 'tag', mode: 'hold' });
  await pair('MISS', revised);
  await pair('HIT', revised);
  await stats(3, native ? 4 : 3, native ? 1 : 2);
  await change(2001, revised);
  await stats(3, native ? 4 : 3, 0, 1);
  await pair('HIT', native ? revised : 'Delayed');
  await change(2001, revised, { purge: 'tag' });
  await pair('MISS', revised);
  await pair('HIT', revised);
  return stats(4, native ? 7 : 4, 0, 1);
}

async function support({ work, astro, pin }) {
  const absent = join(work, 'no-adapter');
  writeFileSync(absent, '');
  assert.throws(() => astro({ silent: false }), error =>
    error.status === 1 && error.stderr.includes('[NoAdapterInstalled]'));
  rmSync(absent);
  const disabled = join(work, 'no-provider');
  writeFileSync(disabled, '');
  astro();
  await serve({ work, pin }, async app => {
    const { pair, change, stats } = client(app, false);
    await pair(null, initial);
    await change(1, revised);
    await pair(null, revised);
    await stats(2, 2);
  });
  rmSync(disabled);
  console.log('  NoAdapterInstalled without adapter, two calls per route without provider');
}

await compare({
  source: 'cache', entry: 'integration.walks.main', prebuilt: process.env.WALKS_BINARY,
  target: process.argv[2],
}, async fixture => {
  await support(fixture);
  fixture.astro();
  for (const binary of [undefined, fixture.binary]) {
    const app = { ...fixture, binary };
    for (const scenario of [freshness, failure, variants, privacy, lateEdit]) {
      await serve(app, async server => {
        const test = client(server);
        const { page, json, page_renders = page, rejected } = await scenario(test);
        const counts = { handlers: [page, json], renders: [page_renders, json], ...test.reads, rejected };
        console.log(' ', binary ? 'Blood' : 'Astro', scenario.name, JSON.stringify(counts));
      });
    }
    await serve(app, server => visit({ ...server, browser: fixture.browser, capture: binary && fixture.capture }));
  }
});
