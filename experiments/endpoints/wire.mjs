import assert from 'node:assert/strict';
import { createConnection } from 'node:net';
import { join } from 'node:path';

export const initial = { group: '/locks', snapshot: '/guide.json' };
export const moved = { group: '/gates', snapshot: '/chart.json' };
export const removed = { group: '', snapshot: '' };
export const opening = { id: '7', gate: 'open' };

const json = 'application/json';
const stream = 'text/plain; charset=utf-8';
const html = 'text/html; charset=utf-8';
const publicCache = 'public, max-age=60';

function request(origin, path, method = 'GET', headers = {}, body) {
  return fetch(origin + path, {
    method, headers: { Origin: origin, 'Accept-Encoding': 'identity', ...headers }, body,
    redirect: 'manual', signal: AbortSignal.timeout(20_000),
  });
}

// Fetch hides any bytes following HEAD and 204 headers. Repeat only
// those safe requests over HTTP/1.1 and read through the server's close.
export async function emptyResponse(origin, method, path, status, label) {
  const { host, hostname, port } = new URL(origin);
  assert.equal(hostname, '127.0.0.1');
  assert(['HEAD', 'OPTIONS'].includes(method));
  const socket = createConnection({ host: hostname, port: Number(port), signal: AbortSignal.timeout(10_000) });
  try {
    socket.write(method + ' ' + path + ' HTTP/1.1\r\nHost: ' + host + '\r\nOrigin: ' + origin +
      '\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n');
    let received = '';
    for await (const chunk of socket) {
      received += chunk.toString('latin1');
      assert(received.length <= 65536, label + ' exceeded the probe limit');
    }
    assert(received.startsWith('HTTP/1.1 ' + status + ' '), label + ' unexpected status line');
    const end = received.indexOf('\r\n\r\n');
    assert(end > 0, label + ' incomplete headers');
    assert.equal(received.length, end + 4, label + ' unexpected bytes after the headers');
  } finally {
    socket.destroy();
  }
}

// The writer cannot send the second line until this client changes the gate.
// A buffered response fails even if it eventually contains the right text.
export async function closeGate(origin, path, readOpen, write) {
  const res = await request(origin, path, 'GET', { Accept: 'text/plain' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), stream);
  assert.equal(res.headers.get('Transfer-Encoding'), 'chunked');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('X-Lock'), 'live');
  assert(res.headers.get('Vary')?.split(/, */).includes('Accept'));
  const reader = res.body.getReader();
  const first = Buffer.from('7 · open\n');
  let bytes = Buffer.alloc(0);
  while (bytes.length < first.length) {
    const { done, value } = await reader.read();
    assert(!done, 'stream ended before the opening line');
    bytes = Buffer.concat([bytes, value]);
  }
  assert.deepEqual(bytes, first);
  const pending = reader.read();
  await Promise.race([
    pending.then(() => assert.fail('stream advanced before the write')),
    readOpen(),
  ]);
  await write(true);
  const rest = [];
  for (let part = await pending; !part.done; part = await reader.read()) rest.push(part.value);
  assert.deepEqual(Buffer.concat(rest), Buffer.from('7 · closed\n'));
  await write(false);
}

export async function inspect(origin, pin, stage, book, dev = false) {
  const native = pin === 'redweft';
  const next = pin === 'next';
  const astro = pin === 'baseline' || pin === 'upgrade';
  const standalone = astro && !dev;
  const pageType = astro ? 'text/html' : html;
  const missingType = native ? 'text/plain' : pageType;
  async function check(method, path, status, type, options = {}) {
    const { allow = null, location = null, lock = null, cache, data, text, headers, body } = options;
    const res = await request(origin, path, method, headers, body);
    const label = pin + (dev ? '/dev/' : '/') + stage + ' ' + method + ' ' + path;
    assert.equal(res.status, status, label);
    for (const [name, expected] of Object.entries({
      'Content-Type': type, Allow: allow, Location: location, 'X-Lock': lock,
      'Cache-Control': cache, 'Set-Cookie': null, 'Retry-After': options.retry ?? null,
    })) {
      if (expected !== undefined) assert.equal(res.headers.get(name), expected, label + ' ' + name);
    }
    if (lock === 'live') assert(res.headers.get('Vary')?.split(/, */).includes('Accept'), label);
    if ((method === 'GET' || method === 'HEAD') && lock === 'live' && type === json && status === 200) {
      assert.equal(res.headers.get('Content-Length'), native ? String(Buffer.byteLength(JSON.stringify(data))) : null, label);
    }
    const result = await res.text();
    if (method === 'HEAD' || status === 204) {
      assert.equal(result, '', label);
      await emptyResponse(origin, method, path, status, label);
    } else if (data) assert.deepEqual(JSON.parse(result), data, label);
    else if (text !== undefined) assert.equal(result, text, label);
    return result;
  }

  // The fixture exports no explicit OPTIONS or HEAD. Keep each server's default visible.
  async function unsupported(method, path, { file = false, post = false } = {}) {
    const allowed = post ? 'GET, HEAD, POST' : 'GET, HEAD';
    if (native) return check(method, path, 405, 'text/plain', { allow: allowed, text: 'Method Not Allowed\n' });
    if (file && standalone) return snapshot(method);
    if (astro && dev && method === 'OPTIONS') return check(method, path, 204, null);
    if (file && dev && pin === 'baseline') {
      return check(method, path, 403, 'text/plain;charset=UTF-8', {
        text: 'Cross-site ' + method + ' form submissions are forbidden',
      });
    }
    if (astro) return check(method, path, 404, pageType);
    if (file && !dev) {
      return check(method, path, 405, null, { allow: allowed, text: 'Method Not Allowed' });
    }
    if (method === 'OPTIONS') {
      return check(method, path, 204, null, { allow: post ? 'GET, HEAD, OPTIONS, POST' : 'GET, HEAD, OPTIONS' });
    }
    return check(method, path, 405, null, { text: '' });
  }

  const literal = { lock: 'literal', cache: 'no-store', data: { id: 'latest' } };
  if (stage === 'collision') {
    await check('GET', '/', 200, json, literal);
    await unsupported('POST', '/');
    return;
  }
  if (['overlap', 'write', 'apart'].includes(stage)) {
    const slash = native ? '/' : '';
    const endpoint = '/log/4' + slash;
    const view = async path => assert.match(await check('GET', path, 200, pageType), /<h1>Log page (<!-- -->)?4<\/h1>/);
    if (stage === 'write') {
      await check('POST', endpoint, 200, json, literal);
      if (native) await check('GET', endpoint, 405, 'text/plain', { allow: 'POST' });
      else await check('GET', endpoint, 404, pageType);
      return;
    }
    await check('GET', endpoint, 200, json, literal);
    if (stage === 'apart') await view('/diary/4' + slash);
    return;
  }
  const page = await check('GET', '/', 200, pageType);
  assert.match(page, /<h1>Reed Lock<\/h1>/);
  if (next) assert.match(page, /data-react="19\.3\.0-canary-89d7b2b4-20261123"/);
  if (stage !== 'initial') {
    for (const old of stage === 'moved' ? [initial] : [initial, moved]) {
      for (const path of [old.snapshot, old.group + '/7', old.group + '/latest']) {
        await check('GET', path, 404, missingType);
        assert(!page.includes(path), 'retired link ' + path);
      }
      await check('POST', old.group + '/7', 404, missingType);
    }
  }
  if (stage === 'removed') {
    assert.match(page, /Records retired/);
    return;
  }

  const path = book.group + '/7';
  const latest = book.group + '/latest';
  assert(page.includes('href="' + path + '"') && page.includes('href="' + book.snapshot + '"'));
  const live = { lock: 'live', cache: 'no-store' };
  const snapshot = method => check(method, book.snapshot, 200, standalone ? json + '; charset=utf-8' : json, {
    text: JSON.stringify(opening), lock: standalone ? null : 'build', cache: standalone ? 'public, max-age=0' : publicCache,
  });
  for (const method of ['GET', 'HEAD']) {
    await snapshot(method);
    await check(method, path, 200, json, { ...live, data: opening });
    await check(method, latest, 200, json, literal);
  }
  for (const method of ['OPTIONS', 'POST', 'DELETE', 'PUT']) {
    await unsupported(method, book.snapshot, { file: true });
    await unsupported(method, latest);
    if (method !== 'POST') await unsupported(method, path, { post: true });
  }
  if (native) {
    await unsupported('POST', '/');
    await unsupported('OPTIONS', '/');
    for (const privatePath of ['/routes.json', '/release/routes.json', '/app/page.md']) {
      await check('GET', privatePath, 404, missingType);
    }
  } else {
    await check('POST', '/', 200, pageType);
    if (standalone) await check('OPTIONS', '/', 200, pageType);
    else await check('OPTIONS', '/', astro ? 204 : 400, null);
  }
  if (next) {
    await check('GET', path + '/?from=log', 308, null, { location: path + '?from=log' });
    await check('GET', book.snapshot + '/', 308, null, { location: book.snapshot });
  } else {
    if (astro) await check('GET', path + '/?from=log', 200, json, { ...live, data: opening });
    else await check('GET', path + '/?from=log', 404, missingType);
    await check('GET', book.snapshot + '/', 404, missingType);
  }
  const headers = { 'Content-Type': json, 'X-Role': 'keeper' };
  const body = JSON.stringify({ gate: 'closed' });
  const unknown = book.group + '/8';
  await check('GET', book.group + '/9', 503, json, { ...live, retry: '30', data: { code: 'gate_offline' } });
  await check('GET', unknown, 404, json, { ...live, data: { code: 'unknown_lock' } });
  await check('POST', unknown, 404, json, { ...live, headers, body, data: { code: 'unknown_lock' } });
  for (const [status, code, sent, input] of [
    [403, 'keeper_required', { 'Content-Type': json }, body],
    [415, 'json_required', { ...headers, 'Content-Type': 'application/octet-stream' }, body],
    [422, 'invalid_gate', headers, '{'],
    [422, 'invalid_gate', headers, '{"gate":"jammed"}'],
  ]) {
    await check('POST', path, status, json, { ...live, headers: sent, body: input, data: { code } });
    await check('GET', path, 200, json, { ...live, data: opening });
  }
  const closed = { id: '7', gate: 'closed' };
  await closeGate(origin, path,
    () => check('GET', path, 200, json, { ...live, data: opening }),
    changed => check('POST', path, 200, json, { ...live, headers, body, data: { ...closed, changed } }));
  await check('GET', path, 200, json, { ...live, data: closed });
  await check('GET', path, 200, stream, { ...live, headers: { Accept: 'text/plain' }, text: '7 · closed\n' });
  await snapshot('GET');
}

export async function keyboard(browser, origin, capture, name) {
  for (const [width, height, javaScriptEnabled] of [[320, 260, false], [1024, 720, true]]) {
    const page = await browser.newPage({ viewport: { width, height }, javaScriptEnabled });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10_000);
    try {
      await page.goto(origin);
      assert.equal(await page.title(), 'Reed Lock · Canal log');
      assert.equal(await page.getByRole('heading').textContent(), 'Reed Lock');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.keyboard.press('Tab');
      assert.equal(await page.locator('a:focus').textContent(), 'Live reading');
      if (width === 320) await page.waitForFunction(() => scrollY > 0);
      if (capture) await page.screenshot({ path: join(capture, 'After-' + name + '-' + width + '.png'), fullPage: true });
      for (const [key, path] of [['Live reading', '/locks/7'], ['Opening record', '/guide.json']]) {
        assert.equal(await page.locator('a:focus').textContent(), key);
        const result = page.waitForResponse(origin + path);
        await Promise.all([page.waitForURL(origin + path), page.keyboard.press('Enter')]);
        assert.deepEqual(await (await result).json(), opening);
        await page.goBack();
        await page.getByRole('heading').waitFor();
        if (path === '/locks/7') {
          if (await page.evaluate(() => document.activeElement === document.body)) await page.keyboard.press('Tab');
          assert.equal(await page.locator('a:focus').textContent(), 'Live reading');
          await page.keyboard.press('Tab');
        }
      }
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
}
