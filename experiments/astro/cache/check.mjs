import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';
import { client } from './client.mjs';
import { serve } from './server.mjs';
import { visit } from './visit.mjs';

const initial = 'Reed beds';
const revised = 'South bank';

async function freshness({ pair, change, stats, native, guarded, pin }) {
  await pair('MISS', initial);
  await pair('HIT', initial);
  await change(1999, revised);
  await pair('HIT', initial);
  await stats(1, 1);
  await change(2000, revised, { mode: 'hold' });
  await pair('HIT', initial);
  await change(2001, revised, { mode: 'hold' });
  await pair('STALE', initial);
  await pair('STALE', initial);
  const renders = !native && !guarded && pin === 'baseline' ? 3 : 2;
  await stats(renders, renders, 2 * (renders - 1));
  await change(2001, revised);
  await stats(renders, renders);
  await pair('HIT', revised);
  return stats(renders, renders);
}

async function failure({ pair, change, stats }) {
  await pair('MISS', initial);
  for (const [i, ms] of [2001, 2999, 3000, 3001].entries()) {
    await change(ms, revised, { mode: 'offline' });
    const expired = ms > 3000;
    await pair(expired ? null : 'STALE', expired ? 503 : initial);
    await stats(2 + i, 2 + i);
  }
  await change(3001, revised);
  await pair('MISS', revised);
  await pair('HIT', revised);
  await stats(6, 6);
  // On the second outage, repair the source inside the stale window.
  await change(5002, 'Towpath', { mode: 'offline' });
  await pair('STALE', revised);
  await change(5003, 'Towpath');
  await pair('STALE', revised);
  await pair('HIT', 'Towpath');
  return stats(8, 8);
}

// Zero stores nothing. A year ends after its last millisecond.
async function lifetimes({ pair, change, stats }) {
  const year = { query: '?life=31536000' };
  for (const title of [initial, revised]) {
    await change(0, title);
    await pair(null, title, { query: '?life=0' });
  }
  await pair('MISS', revised, year);
  await change(31_536_000_000, 'Towpath');
  await pair('HIT', revised, year);
  await change(31_536_000_001, 'Towpath');
  await pair('MISS', 'Towpath', year);
  return stats(4, 4);
}

// The reply expired before the clock went back. Astro serves it again.
async function rollback({ pair, change, stats, native }) {
  await pair('MISS', initial);
  await change(3001, revised, { mode: 'offline' });
  await pair(null, 503);
  await change(1000, revised, { mode: 'offline', rewind: true });
  await pair(native ? null : 'HIT', native ? 503 : initial);
  await change(3001, revised);
  await pair('MISS', revised);
  return stats(native ? 4 : 3, native ? 4 : 3);
}

async function variants({ pair, change, stats, native, guarded }) {
  const wholePath = native || guarded;
  const short = { query: '?view=short&order=late', short: true, late: true };
  const miles = { headers: { 'X-Units': 'mi' }, miles: true };
  await pair('MISS', initial);
  await pair('HIT', initial, { query: '?utm_source=guide' });
  await pair('MISS', initial, short);
  await pair('HIT', initial, { ...short, query: '?order=late&view=short' });
  await pair('MISS', initial, miles);
  await pair('HIT', initial, miles);
  await pair('HIT', initial);
  await stats(3, 3);

  // Path purge removes both header variants. Astro alone keeps the query variant.
  await change(1, revised);
  await pair('HIT', initial);
  await change(1, revised, { purge: 'path' });
  const endpoint = { json: initial, jsonResult: 'HIT' };
  await pair('MISS', revised, endpoint);
  await pair('MISS', revised, { ...miles, ...endpoint });
  await pair(wholePath ? 'MISS' : 'HIT', wholePath ? revised : initial, { ...short, ...endpoint });
  await stats(wholePath ? 6 : 5, 3);

  await change(2, 'Footbridge', { purge: 'tag' });
  await pair('MISS', 'Footbridge');
  await pair('MISS', 'Footbridge', short);
  await pair('MISS', 'Footbridge', miles);
  await pair('HIT', 'Footbridge');
  return stats(wholePath ? 9 : 8, 6);
}

// The store holds eight replies, so four variants of both routes.
async function eviction({ pair, stats, native }) {
  const short = { query: '?view=short', short: true };
  const late = { query: '?view=short&order=late', short: true, late: true };
  const miles = { headers: { 'X-Units': 'mi' }, miles: true };
  for (const variant of [{}, short, late, miles]) await pair('MISS', initial, variant);
  await pair('HIT', initial);
  await pair('MISS', initial, { ...short, ...miles });
  for (const variant of [{}, late, miles]) await pair('HIT', initial, variant);
  await pair('MISS', initial, short);
  await stats(6, 6);
  // Eight unknown queries fill the Astro store. Blood never stores them.
  for (let i = 0; i < 8; i++) await pair('MISS', initial, { query: '?token=' + i, unknown: true });
  for (const variant of [{}, short, late, miles]) await pair(native ? 'HIT' : 'MISS', initial, variant);
  return stats(native ? 14 : 18, native ? 14 : 18);
}

// An ignored parameter can repeat. Astro stores a repeated filter as a new
// key. The typed Blood route refuses it before the handler.
async function repeats({ pair, stats, native }) {
  const short = { query: '?view=short', short: true };
  const twice = { query: '?view=short&view=short', short: true };
  await pair('MISS', initial);
  await pair('HIT', initial, { query: '?utm_source=a&utm_source=b' });
  await pair('MISS', initial, short);
  for (const result of ['MISS', 'HIT']) await pair(native ? null : result, native ? 400 : initial, twice);
  await pair('HIT', initial, short);
  return stats(native ? 2 : 3, native ? 2 : 3);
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
  await pair('HIT', initial);
  // At a deliberately mixed URL, a warm public entry reaches the member
  // before Astro can call cache.set(false). No private copy may reach a guest.
  const optional = { query: '?view=optional' };
  const member = { ...optional, headers: { 'X-Test-Access': 'iris' } };
  await pair(null, revised, { ...member, reader: 'iris' });
  await pair('MISS', revised, optional);
  for (const reader of ['iris', 'zoe', 'jay']) {
    const title = native && reader === 'zoe' ? 403 : revised;
    await pair('HIT', title, { ...optional, headers: { 'X-Test-Access': reader }, reader: native ? reader : undefined });
    await pair('HIT', revised, optional);
  }
  return stats(native ? 17 : 13, native ? 17 : 13);
}

async function lateEdit({ pair, change, stats, native, guarded }) {
  await pair('MISS', initial);
  await change(2001, 'Delayed', { mode: 'hold' });
  await pair('STALE', initial);
  await stats(2, 2, 2);
  await change(2001, revised, { purge: 'tag', mode: 'hold' });
  await pair('MISS', revised);
  await pair('HIT', revised);
  await stats(3, 3, 2);
  await change(2001, revised);
  await stats(3, 3, 0, 2);
  await pair('HIT', native || guarded ? revised : 'Delayed');
  await change(2001, revised, { purge: 'tag' });
  await pair('MISS', revised);
  await pair('HIT', revised);
  return stats(4, 4, 0, 2);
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
  process.stdout.write(execFileSync(process.execPath, ['late-edits.mjs', fixture.pin], { cwd: fixture.work, encoding: 'utf8' }));
  for (const [name, binary] of [['Astro'], ['Astro guarded'], ['Blood', fixture.binary]]) {
    const guarded = name === 'Astro guarded';
    if (guarded) {
      writeFileSync(join(fixture.work, 'guard'), '');
      fixture.astro();
    }
    const app = { ...fixture, binary, guarded };
    for (const scenario of [freshness, failure, lifetimes, rollback, variants, eviction, repeats, privacy, lateEdit]) {
      await serve(app, async server => {
        const test = client(server);
        const { page, json, page_renders = page, json_renders = json, rejected } = await scenario(test);
        const counts = { handlers: [page, json], renders: [page_renders, json_renders], ...test.reads, rejected };
        console.log(' ', name, scenario.name, JSON.stringify(counts));
      });
    }
    await serve(app, server => visit({ ...server, browser: fixture.browser, capture: binary && fixture.capture }));
  }
});
