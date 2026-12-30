import assert from 'node:assert/strict';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const both = { card: 1, data: 1 };
const cardOnly = { card: 1 };

export async function requests(origin, { project, mode, native, realTime, result }) {
  const get = (path, init) => fetch(origin + path, {
    signal: AbortSignal.timeout(30_000), redirect: 'manual', ...init,
  });
  const metadata = async () => {
    const response = await get('/change/');
    assert.equal(response.status, 200);
    return response.json();
  };
  const boot = await metadata();
  const started = performance.now();
  if (!native) {
    const version = '19.3.0-canary-89d7b2b4-20261123';
    assert.equal(boot.react, version);
    assert.equal(boot.reactDom, version);
    result.runtime = { react: boot.react, reactDom: boot.reactDom };
  }
  const nextDev = !native && mode === 'dev';
  const totals = { data: 0, card: 0, viewer: 0, writes: 0 };
  const observations = [];
  let seconds = 0;

  async function checkCounts(scenario, { optionalLookup, ...additions }) {
    for (const [name, count] of Object.entries(additions)) totals[name] += count;
    // The dev server can return before its background refresh starts.
    const until = Date.now() + 10_000;
    let actual;
    do {
      if (native) actual = await metadata();
      else {
        actual = { data: 0, card: 0, viewer: 0, writes: 0 };
        for (const event of readFileSync(join(project, 'calls'), 'utf8').split('\n').filter(Boolean)) {
          assert.ok(Object.hasOwn(actual, event), 'Unknown fixture event');
          actual[event]++;
        }
      }
      if (!nextDev || Object.keys(totals).every(key => actual[key] >= totals[key])) break;
      await delay(25);
    } while (Date.now() < until);
    // On the first page after a Route Handler reads its own edit, the
    // production handler performed either zero or one extra data lookup.
    if (optionalLookup && actual.data === totals.data + 1) totals.data++;
    assert.deepEqual(actual, totals, scenario + ' cumulative calls');
    return actual;
  }

  async function change(kind, time, caption = '', status = 204) {
    seconds = time;
    const ms = seconds * 1000;
    if (!native && realTime) {
      const wait = ms - (performance.now() - started);
      if (wait > 0) {
        console.error('Waiting for the real Next.js clock to reach ' + seconds + ' seconds.');
        await delay(wait);
      }
    } else if (!native) {
      writeFileSync(join(project, 'next-offset'), String(ms));
      renameSync(join(project, 'next-offset'), join(project, 'offset'));
    }
    const response = await get('/change/', {
      method: 'POST', headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ kind, ms, caption }),
    });
    assert.equal(response.status, status, kind + ' HTTP status');
    if (status === 200) {
      const current = await response.json();
      assert.deepEqual(current, { caption: 'Revised' }, 'The edit must read its own write');
      const retry = totals.writes === 1;
      const scenario = retry ? 'retry edit' : 'edit';
      const calls = await checkCounts(scenario, { data: 1, writes: retry ? 0 : 1 });
      observations.push({ scenario, seconds, ...current, calls });
    } else {
      await response.arrayBuffer();
      await checkCounts(kind, {});
    }
    if (!native) assert.equal((await metadata()).origin - boot.origin, realTime ? 0 : ms, 'Next.js clock offset');
  }

  async function visit(scenario, room, expected, work = {}, slug = 'ebb', second = false) {
    const path = '/' + room.toLowerCase() + '/';
    const visit = totals.viewer + 1;
    const reader = visit % 2 ? 'Ada' : 'Guest';
    const response = await get(path, {
      headers: { 'x-print': slug, 'x-reader': reader, 'x-visit': String(visit) },
    });
    const html = await response.text();
    assert.equal(response.status, 200, scenario);
    const policy = response.headers.get('cache-control');
    assert.match(policy, /no-store/, scenario);
    if (!native && mode === 'production') assert.match(policy, /private/, scenario);
    assert.ok(html.includes('<h1>' + room + '</h1>'), scenario);
    assert.equal(html.match(/<aside>([^<]*)<\/aside>/)?.[1], reader + ' · visit ' + visit, scenario);
    const article = html.match(/<article>(.*?)<\/article>/s)?.[1];
    let caption;
    if (expected === 'Unavailable') {
      assert.equal(article, undefined, scenario);
      assert.ok(html.includes('<p>Unavailable</p>'), scenario);
      caption = 'Unavailable';
    } else {
      const place = room === 'Gallery' ? 'On the wall' : 'In the drawer';
      const title = (slug === 'ebb' ? 'Ebb tide' : 'Flood tide') + (second ? ', second edition' : '');
      assert.ok(article?.includes('<small>' + place + '</small><h2>' + title + '</h2>'), scenario);
      caption = article.match(/<p>([^<]+)<\/p>/)?.[1];
      assert.equal(caption, expected, scenario);
    }
    const calls = await checkCounts(scenario, { viewer: 1, ...work });
    observations.push({ scenario, seconds, path, slug, caption, calls });
    result.cacheControl ??= policy;
  }

  await checkCounts('cold start', {});
  return { change, visit, observations };
}

export async function exercise(origin, options) {
  const { change, visit, observations } = await requests(origin, options);
  const { native, mode } = options;
  await change('edit', 0, '', 409);
  await visit('cold', 'Gallery', 'Sunrise', both);
  await visit('shared data', 'Desk', 'Sunrise', cardOnly);
  await visit('warm card', 'Gallery', 'Sunrise');
  await visit('different argument', 'Gallery', 'Moonrise', both, 'flood');
  await visit('shared other argument', 'Desk', 'Moonrise', cardOnly, 'flood');

  await change('source', 40, 'Unpublished');
  await visit('past client stale time', 'Gallery', 'Sunrise');
  await change('source', 130, 'Unpublished');
  await visit('refresh gallery only', 'Gallery', 'Sunrise', cardOnly);
  await visit('refresh desk only', 'Desk', 'Sunrise', cardOnly);

  await change('source', 140, 'Path');
  await change('path', 140);
  await visit('other path before', 'Desk', 'Sunrise');
  await visit('target path', 'Gallery', 'Path', both);
  await visit('other path after', 'Desk', 'Sunrise');
  await visit('second argument on target', 'Gallery', 'Moonrise', both, 'flood');

  await change('source', 150, 'Swell');
  await change('tag', 150);
  await visit('tag', 'Gallery', 'Swell', both);
  await visit('inherited tag', 'Desk', 'Swell', cardOnly);
  await visit('unrelated tag', 'Gallery', 'Moonrise', {}, 'flood');

  const afterEdit = native ? cardOnly : mode === 'dev' ? both : { card: 1, optionalLookup: true };
  for (const [operation, time] of [['edit', 160], ['retry', 165]]) {
    await change('edit', time, '', 200);
    await visit('first page after ' + operation, 'Desk', 'Revised', afterEdit);
    await visit('second page after ' + operation, 'Gallery', 'Revised', cardOnly);
  }

  await change('source', 420);
  await visit('failed refresh', 'Gallery', !native && mode === 'production' ? 'Unavailable' : 'Revised', both);
  await change('source', 450, 'Rescue');
  await visit('retry refresh', 'Gallery', !native && mode === 'dev' ? 'Revised' : 'Rescue', both);
  await visit('recovered', 'Gallery', 'Rescue');
  await change('source', 1200);
  await visit('hard expiry', 'Gallery', 'Unavailable', both);
  await change('source', 1250, 'Morning');
  await visit('retry cold miss', 'Gallery', 'Morning', both);
  return observations;
}

export async function restart(origin, options) {
  const session = await requests(origin, options);
  await session.change('source', 0, 'Dawn');
  await session.visit('same build restart', 'Gallery', 'Dawn', both);
  await session.visit('rewarmed', 'Gallery', 'Dawn');
  return session;
}

export async function deploy(session, native) {
  await session.change('source', 5, 'Evening');
  if (native) await session.change('deploy', 5);
  await session.visit('second edition', 'Gallery', 'Evening', both, 'ebb', true);
  return session.observations.at(-1);
}
