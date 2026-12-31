import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';

// Keep requests identical across independent builds of the journal. The raw
// HTTP client preserves separate field lines and literal apostrophes in paths.
export async function requests(name, origin, mode, stage = () => {}) {
  const exporting = mode === 'export';
  const astro = name === 'astro';
  const next = name === 'next';
  const blood = name === 'redweft';
  const results = {};
  async function read(label, path, status, headers = {}, method = 'GET') {
    stage(name + '.' + label);
    const req = request(origin, { path, method, headers, signal: AbortSignal.timeout(30_000) });
    const response = once(req, 'response');
    req.end();
    const [reply] = await response;
    const body = (await reply.setEncoding('utf8').toArray()).join('');
    assert.equal(reply.statusCode, status, name + ' ' + label);
    const { location = null, 'cache-control': cache = null, vary } = reply.headers;
    assert.equal(reply.headers['set-cookie'], undefined);
    if (![301, 307, 308].includes(status)) assert.equal(location, null);
    if (status === 405) assert.equal(reply.headers.allow, 'GET, HEAD');
    if ([307, 400, 406].includes(status)) {
      assert.match(cache, /no-store/);
      assert.equal(vary, 'Accept-Language, Cookie');
    }
    if (method === 'HEAD' || status === 304) assert.equal(body, '');
    if (status === 200) assert.match(reply.headers['content-type'], path.endsWith('.css') ? /^text\/css/ : /^text\/html/);
    results[label] = label === 'long-query'
      ? { status, locationBytes: location?.length ?? 0, cache } : { status, location, cache };
    return { body, location, cache, hit: reply.headers['x-nextjs-cache'], etag: reply.headers.etag };
  }

  for (const path of ['/de/', '/de/ferry/', '/FR/', '/fr-CA/', '/france/', '/fr/en/', '/fr/removed/']) {
    await read('missing-' + path, path, 404, { 'Accept-Language': 'fr' });
  }
  await read('stylesheet', '/journal.css', 200, { 'Accept-Language': 'fr' });
  if (exporting) {
    for (const path of ['/', '/fr', '/ferry/', '/en/ferry/', '/fr/ferry/']) await read('absent-' + path, path, 404);
  } else {
    // Check both hops manually. A client following redirects could hide a loop
    // or a second decision that silently changed the requested language.
    const query = '?trip=late&tag=a+b&tag=c%2Bd&empty=&from=%2Fguide%3Fx%3D1';
    for (const [label, accept, choice, expected] of [
      ['default', null, '', 'en'],
      ['quality', 'en;q=0.5, FR;q=0.9', '', 'fr'],
      ['explicit', 'en', 'FR', 'fr'],
      ['unknown-cookie', 'fr', 'de', 'fr'],
      ['unknown-header', 'de', '', 'en'],
      ['zero', 'en;q=0, *;q=0.2', '', astro ? 'en' : 'fr'],
      ['region', 'fr-CA', '', blood ? 'fr' : 'en'],
      ['tie', 'fr, en', '', next ? 'en' : 'fr'],
      ['split-refusal', ['*;q=0', 'fr'], '', 'fr'],
      ['split-quality', ['en;q=0.3', 'fr;q=0.7'], '', 'fr'],
      ['split-tie', ['fr;q=0.8', 'en;q=0.8'], '', next ? 'en' : 'fr'],
      ['malformed', 'fr;q=2, en;q=0.7', '', blood ? 'en' : 'fr'],
      ['refused', '*;q=0', '', blood ? null : 'en'],
    ]) {
      const page = label === 'explicit' ? '/ferry/' : '/';
      const headers = accept ? { 'Accept-Language': accept } : {};
      if (choice) headers.Cookie = 'NEXT_LOCALE=' + choice;
      const { location } = await read(label, page + query, expected ? 307 : 406, headers);
      if (Array.isArray(accept)) {
        const combined = await read(label + '-combined', page + query, 307, { 'Accept-Language': accept.join(', ') });
        assert.equal(combined.location, location);
      }
      if (!expected) continue;
      assert.equal(location, '/' + expected + page + query);
      const { body } = await read(label + '-target', location, 200, headers);
      assert.ok(body.includes('<html lang="' + expected + '"'));
      if (page === '/ferry/') assert.ok(body.includes('Traversée du soir · 18:30'));
    }
    assert.equal((await read('head', '/', 307, { 'Accept-Language': 'fr' }, 'HEAD')).location, '/fr/');
    await read('head-target', '/fr/', 200, { 'Accept-Language': 'en' }, 'HEAD');
    await read('post', '/', blood ? 405 : 404, { Origin: origin, 'Accept-Language': 'fr' }, 'POST');
    const long = await read('long-query', '/?name=' + "'".repeat(2800), blood ? 400 : 307, { 'Accept-Language': 'fr' });
    assert.equal(long.location, blood ? null : '/fr/?name=' + '%27'.repeat(2800));
    if (long.location) await read('long-query-target', long.location, 200);
    const slash = (await read('slash', '/fr' + query, astro ? 301 : 308)).location;
    assert.equal(slash, '/fr/' + (next ? query.replace('a+b', 'a%20b') : query));
    assert.deepEqual([...new URL(slash, origin).searchParams], [...new URLSearchParams(query)]);
    await read('slash-target', slash, 200);
  }

  // Alternate requests to the same two static keys with hostile hints. Vary
  // the timetable on each pass so that a stored request result would fail.
  for (const [i, lang] of ['en', 'fr', 'en', 'fr'].entries()) {
    const other = lang === 'en' ? 'fr' : 'en';
    const headers = { 'Accept-Language': other, Cookie: 'NEXT_LOCALE=' + other };
    const path = '/' + lang + '/';
    const guide = await read('guide-' + i, path, 200, headers);
    const title = lang === 'fr' ? 'Le phare du Nord' : 'The North Light';
    assert.ok(guide.body.includes('<h1>' + title + '</h1>'));
    assert.ok(guide.body.includes('<figcaption lang="en">North Sound, looking west</figcaption>'));
    if (exporting) continue;
    if (astro) {
      assert.equal(guide.cache, 'public, max-age=0');
      assert.ok(guide.etag);
      const conditional = { 'If-None-Match': guide.etag };
      await read('validate-' + i, path, 304, conditional);
      const alternate = await read('different-language-' + i, '/' + other + '/', 200, conditional);
      assert.notEqual(alternate.etag, guide.etag);
      assert.ok(alternate.body.includes('<html lang="' + other + '"'));
    } else if (next && mode !== 'dev') {
      assert.equal(guide.hit, 'HIT');
      assert.equal(guide.cache, 's-maxage=31536000');
    } else assert.match(guide.cache, /no-store/);
    const late = i >= 2;
    const timetable = await read('ferry-' + i, path + 'ferry/' + (late ? '?trip=late' : ''), 200, headers);
    assert.match(timetable.cache, /no-store/);
    const time = lang === 'fr' ? (late ? 'Traversée du soir · 18:30' : 'Traversée du matin · 08:15')
      : (late ? 'Evening sailing · 18:30' : 'Morning sailing · 08:15');
    assert.ok(timetable.body.includes('<p class="section">' + time + '</p>'));
  }
  return results;
}
