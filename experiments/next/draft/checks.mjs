import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import published from './published.json' with { type: 'json' };
import proof from './proof.json' with { type: 'json' };
import { browse } from './browser.mjs';

const products = ['/feed.xml', '/search.json', '/sitemap.xml'];
const note = published.path;
const withheld = [proof.path, proof.title, proof.body, 'Private preview'];
const noStore = response => assert.ok(response.headers.get('cache-control')?.includes('no-store'), 'Expected no-store');
function clean(text, excluded = withheld) {
  for (const marker of excluded) assert.ok(!text.includes(marker), 'Found a private value in public output');
}

function scan(root, excluded, include = () => true) {
  let count = 0;
  for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !include(file.name)) continue;
    clean(readFileSync(join(file.parentPath, file.name)), excluded);
    count++;
  }
  assert.ok(count > 0, 'No public artifacts checked');
  return count;
}

export function artifacts({ project, native, identities }) {
  const excluded = [...withheld, ...Object.values(identities)];
  if (native) {
    const root = join(project, 'cache');
    assert.ok(readFileSync(join(root, 'page-0.html'), 'utf8').includes(published.title));
    return { shared: scan(root, excluded) };
  }
  const build = join(project, '.next');
  const shared = join(build, 'server/app');
  assert.ok(readFileSync(join(shared, 'marsh.html'), 'utf8').includes(published.title));
  const fetchCache = join(build, 'cache/fetch-cache');
  return {
    shared: scan(shared, excluded, file => /\.(html|rsc|body|meta)$/.test(file)),
    client: scan(join(build, 'static'), excluded),
    fetch: existsSync(fetchCache) ? scan(fetchCache, excluded) : 0,
  };
}

async function outputs(origin, headers = {}) {
  for (const path of products) {
    const response = await fetch(origin + path, { headers });
    assert.equal(response.status, 200, path);
    const body = await response.text();
    clean(body);
    assert.ok(body.includes(note), path);
    if (path === '/search.json') {
      assert.deepEqual(JSON.parse(body).pages.map(page => [page.path, page.title]), [[note, published.title]]);
    } else if (path === '/sitemap.xml') {
      assert.deepEqual([...body.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]), ['https://press.example' + note]);
    } else {
      assert.ok(body.includes('<title>' + published.title + '</title>') && body.includes(published.body));
    }
  }
  const missing = await fetch(origin + proof.path, { headers });
  assert.equal(missing.status, 404);
  clean(await missing.text(), [proof.title, proof.body]);
}

export async function checkExport(origin, root) {
  const files = scan(root, withheld);
  const response = await fetch(origin + note);
  assert.equal(response.status, 200);
  assert.ok((await response.text()).includes(published.title));
  assert.ok(!(await (await fetch(origin + '/')).text()).includes('Preview next edition'));
  assert.equal((await fetch(origin + '/preview/enable/', { method: 'POST' })).status, 404);
  await outputs(origin);
  return { files, products };
}

export async function exercise(options) {
  const { project, native, origin, identities, report, mode } = options;
  const login = 'fixture=' + identities.editor;
  const reader = 'fixture=' + identities.reader;
  const marker = native ? '__Host-redweft-draft' : '__prerender_bypass';
  const access = (now, allowed = true, expires = 120) =>
    writeFileSync(join(project, 'access.json'), JSON.stringify({ now, expires, allowed }));

  async function read(cookie, preview = false, extra = {}) {
    const headers = { ...extra, ...(cookie && { cookie }) };
    const response = await fetch(origin + note, { headers });
    assert.equal(response.status, 200, 'Read the note');
    const text = await response.text();
    clean(text, Object.values(identities));
    if (preview) {
      noStore(response);
      assert.ok(text.includes(proof.title) && text.includes(proof.body) && text.includes('Private preview'));
    } else {
      clean(text);
      assert.ok(text.includes(published.title) && text.includes(published.body), 'Expected the published note');
    }
    return response.headers.get('cache-control');
  }

  async function change(action, cookie, expected = 303, requestOrigin = origin) {
    const response = await fetch(origin + '/preview/' + action + '/?next=https://elsewhere.invalid/', {
      method: 'POST', redirect: 'manual', headers: { cookie, origin: requestOrigin },
    });
    assert.equal(response.status, expected, action);
    noStore(response);
    const headers = response.headers.getSetCookie();
    if (expected === 403) {
      assert.equal(headers.length, 0);
      assert.equal(response.headers.get('location'), null);
      return;
    }
    assert.equal(response.headers.get('location'), note);
    assert.equal(headers.length, 1);
    const [pair, ...attributes] = headers[0].split(/;\s*/);
    assert.ok(pair.startsWith(marker + '='));
    const on = action === 'enable';
    assert.equal(pair.length > marker.length + 1, on);
    const dev = !native && mode === 'dev';
    const expectedAttributes = ['Path=/', 'HttpOnly', 'SameSite=' + (native || dev ? 'Lax' : 'None')];
    if (!dev) expectedAttributes.push('Secure');
    if (!on) expectedAttributes.push(native ? 'Max-Age=0' : 'Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    assert.deepEqual(attributes.map(value => value.toLowerCase()).sort(), expectedAttributes.map(value => value.toLowerCase()).sort());
    report[action] = { status: response.status, destination: note, marker, attributes };
    return pair;
  }

  access(100);
  report.publicPolicy = await read();
  await read(login);
  await change('enable', reader, 403);
  await change('enable', login, 403, 'https://elsewhere.invalid');
  const get = await fetch(origin + '/preview/enable/', { headers: { cookie: login }, redirect: 'manual' });
  assert.equal(get.status, 405);
  assert.equal(get.headers.getSetCookie().length, 0);
  const pair = await change('enable', login);
  const active = login + '; ' + pair;
  report.previewPolicy = await read(active, true);
  await Promise.all([read(pair), read(reader + '; ' + pair), read(login), read(active + 'x'), read(active, true)]);
  await outputs(origin, { cookie: active });

  report.prefetch = {};
  const probes = [{ purpose: 'prefetch' }, { 'sec-purpose': 'prefetch;prerender' }, { 'x-moz': 'prefetch' }];
  if (!native) probes.push({ 'next-router-prefetch': '1', rsc: '1' }, { 'next-router-segment-prefetch': '/marsh/__PAGE__', rsc: '1' });
  for (const probe of probes) {
    const key = Object.keys(probe)[0];
    const response = await fetch(origin + note, { headers: { cookie: active, ...probe } });
    assert.equal(response.status, native ? 200 : 204, key);
    noStore(response);
    clean(await response.text());
    report.prefetch[key] = response.status;
  }
  await change('disable', reader + '; ' + pair, 403);
  await read(active, true);
  access(101, false);
  await read(active);
  await change('enable', login, 403);
  rmSync(join(project, 'access.json'));
  await read(active);
  await change('enable', login, 403);
  access(119);
  await read(active, true);
  access(120);
  await read(active);
  await change('enable', login, 403);
  access(121, true, 200);
  await read(active);
  const fresh = login + '; ' + await change('enable', login);
  await read(fresh, true);
  await change('disable', fresh);
  await read(fresh);
  await change('disable', fresh);
  await read();
  report.deadline = { issued: 100, lastAllowed: 119, firstDenied: 120 };
  report.products = products;
  await browse(options, access);
}
