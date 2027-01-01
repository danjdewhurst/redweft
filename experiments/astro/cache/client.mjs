import assert from 'node:assert/strict';

// Expected rows come from the test plan, independently of both renderers.
function expected(title, { miles, short, late, reader }) {
  const first = { time: '09:00', title, distance: miles ? '2 mi' : '3 km' };
  const middle = { time: '11:30', title: 'Salt meadow', distance: miles ? '5 mi' : '8 km' };
  const last = { time: '15:00', title: 'Ferry steps', distance: miles ? '1 mi' : '2 km' };
  if (reader === 'iris') return { heading: 'Iris’s walk', walks: [first] };
  if (reader === 'jay') return { heading: 'Jay’s walk', walks: [middle] };
  if (short) return { heading: 'Short walks', walks: late ? [last, first] : [first, last] };
  return { heading: 'Estuary walks', walks: [first, middle, last] };
}

function html(text) {
  const rows = /<li>\s*<time>([^<]+)<\/time>\s*<b>([^<]+)<\/b>\s*<span>([^<]+)<\/span>\s*<\/li>/g;
  const walks = Array.from(text.matchAll(rows), ([, time, title, distance]) => ({ time, title, distance }));
  assert.equal(walks.length, text.match(/<li>/g)?.length);
  return { heading: text.match(/<h1>([^<]+)<\/h1>/)?.[1], walks };
}

export function client({ origin, native, pin, guarded }, enabled = true) {
  const reads = { MISS: [0, 0], HIT: [0, 0], STALE: [0, 0], unmarked: [0, 0] };
  async function request(path, options = {}, policy = 'no-store') {
    const response = await fetch(origin + path, {
      redirect: 'manual', signal: AbortSignal.timeout(10000), ...options,
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    const text = bytes.toString();
    const { headers, status } = response;
    assert.equal(headers.get('Cache-Control'), policy, path + ' HTTP policy');
    for (const name of ['CDN-Cache-Control', 'Cache-Tag']) assert(!headers.has(name), path + ' ' + name);
    if (!path.includes('view=remember')) assert(!headers.has('Set-Cookie'), path + ' issued a cookie');
    const result = headers.get(native ? 'X-Fixture-Read' : 'X-Astro-Cache');
    if (!path.startsWith('/walks')) assert.equal(result, null, path);
    return { status, headers, bytes, text, result };
  }

  async function change(ms, title, { mode = 'live', purge = 'none', rewind = false, access = 'edit', status = 204 } = {}) {
    const response = await request('/control', {
      method: 'POST', body: JSON.stringify({ ms, title, mode, purge, rewind }),
      headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Test-Access': access },
    });
    assert.equal(response.status, status, 'change ' + purge);
  }

  async function stats(renders, json, waiting = 0, rejected = 0) {
    const response = await request('/control');
    assert.equal(response.status, 200);
    const actual = JSON.parse(response.text);
    const visits = Object.values(reads).reduce((count, pair) => count + pair[0], 0);
    const expected = native ? { page: visits, page_renders: renders, json_renders: json, rejected } : { page: renders, enabled };
    assert.deepEqual(actual, { ...expected, json: native ? visits : json, waiting }, 'handler counts');
    return actual;
  }

  async function read(index, want, title, options) {
    const { query = '', headers = {}, vary = 'X-Units', setsCookie = false } = options;
    const path = ['/walks/', '/walks.json'][index] + query;
    const { status, bytes, text, result, headers: received } = await request(path, { headers });
    assert.equal(status, typeof title === 'number' ? title : 200, path + ' status');
    assert.equal(result, want, path + ' server cache');
    if (status === 400) return assert.equal(JSON.parse(text).detail, "duplicate query parameter 'view'", path);
    reads[result ?? 'unmarked'][index]++;
    if (status !== 200) {
      assert.equal(text, status === 403 ? 'Denied' : 'Unavailable', path);
      return;
    }
    assert.equal(received.get('Vary'), vary, path);
    assert.equal(received.has('Set-Cookie'), setsCookie, path);
    assert.match(received.get('Content-Type'), index ? /^application\/json/ : /^text\/html/);
    const data = index ? JSON.parse(text) : html(text);
    assert.deepEqual(data, expected(title, options), path + ' listing');
    // A hit repeats the bytes and the media type of the handler.
    if (index) {
      assert.equal(received.get('Content-Type'), 'application/json', path);
      assert.deepEqual(bytes, Buffer.from(JSON.stringify(expected(title, options))), path + ' bytes');
    }
    if (!options.reader) assert(!/Iris|Jay/.test(text), path + ' leaked private copy');
  }

  // The native cache stores declared variants only. Check the bypass of a
  // private or unknown request, including when it sees a newer source.
  async function pair(result, title, options = {}) {
    const { Cookie, 'X-Test-Access': access } = options.headers ?? {};
    const bypass = native && (Cookie || access || options.unknown);
    await read(0, bypass ? null : result, title, options);
    await read(1, bypass ? null : options.jsonResult ?? result, options.json ?? title, options);
  }

  async function forms() {
    for (const [sameOrigin, save, access, status, policy] of [
      [false, false, 'edit', pin === 'baseline' ? 204 : 403, pin === 'baseline' ? 'no-store' : null],
      [true, false, 'read', 403, 'no-store'],
      [true, true, 'edit', 500, null],
      [true, false, 'edit', 204, 'no-store'],
    ]) {
      const reply = await request('/form', {
        method: 'POST', body: new URLSearchParams({ save: save ? 'yes' : 'no' }),
        headers: { Origin: origin, 'X-Test-Access': access, ...(sameOrigin ? { 'Sec-Fetch-Site': 'same-origin' } : {}) },
      }, policy);
      assert.equal(reply.status, status);
      if (status === 403 && !sameOrigin) assert.match(reply.text, /Cross-site POST/);
      else assert.equal(reply.text, '');
    }
    const probe = await request('/form');
    assert.equal(probe.status, 200);
    assert.deepEqual(JSON.parse(probe.text), { forms: pin === 'baseline' ? 4 : 3, writes: 1 });
  }

  return { native, pin, guarded, change, pair, stats, forms, reads };
}
