import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pins, reference } from './project.mjs';
import { emptyResponse } from './wire.mjs';

const [pin, executable] = process.argv.slice(2);
if (process.argv.length !== 4 || !Object.hasOwn(pins, pin)) {
  console.error('usage  node experiments/endpoints/files.mjs baseline|upgrade|next PATH_TO_CANAL');
  process.exit(2);
}
const binary = resolve(executable);
const { root, next, env, cli, serve, prepare } = reference(pin, binary);
const json = 'application/json';
const opening = '{"id":"7","gate":"open"}';
const body = '{"gate":"closed"}';
const refusal = 'Method Not Allowed\n';

// What each server answers for the public record.
function expected(who, method) {
  // The adapter's own file server ignores the method and the headers of the build.
  if (who === 'astro') return { status: 200, type: json + '; charset=utf-8', text: opening, cache: 'public, max-age=0' };
  if (method === 'GET' || method === 'HEAD') {
    return { status: 200, type: json, text: opening, cache: 'public, max-age=60', lock: 'build' };
  }
  const options = method === 'OPTIONS';
  if (who === 'redweft' || who === 'host') return { status: 405, type: 'text/plain', allow: 'GET, HEAD', text: refusal };
  if (who === 'next') return { status: 405, allow: 'GET, HEAD', text: refusal.trim() };
  if (who === 'next-dev') return options ? { status: 204, allow: 'GET, HEAD, OPTIONS', text: '' } : { status: 405, text: '' };
  if (options) return { status: 204, text: '' };
  return pin === 'baseline'
    ? { status: 403, type: 'text/plain;charset=UTF-8', text: 'Cross-site ' + method + ' form submissions are forbidden' }
    : { status: 404, type: 'text/html' };
}

// Record every file below a public directory, so a write cannot add, change or remove one.
const inventory = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
  .map(entry => join(entry.parentPath, entry.name)).sort()
  .map(path => path.slice(dir.length) + ' ' + createHash('sha256').update(readFileSync(path)).digest('hex'));

// Fetch hides nothing here. Compare raw bytes, because text() drops a leading byte order mark.
const bytes = async reply => Buffer.from(await reply.arrayBuffer());
const send = (origin, path, method, sent = { 'Content-Type': json, 'X-Role': 'keeper' }) => fetch(origin + path, {
  method, redirect: 'manual', signal: AbortSignal.timeout(20_000),
  headers: { Origin: origin, 'Accept-Encoding': 'identity', ...sent },
  body: ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : body,
});

// "dirs" holds every directory that the server could publish from. "stored" is the
// cookie that the build wrote, if it kept one.
async function inspect(origin, who, dirs, stored) {
  const before = dirs.map(inventory);
  const unchanged = label => assert.deepEqual(dirs.map(inventory), before, label + ' changed a public file');
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE', 'GET']) {
    const reply = await send(origin, '/guide.json', method);
    const want = expected(who, method);
    const label = [pin, who, method].join(' ');
    assert.equal(reply.status, want.status, label);
    for (const [name, value] of Object.entries({
      'Content-Type': want.type, Allow: want.allow, 'X-Lock': want.lock, 'Cache-Control': want.cache,
      'Set-Cookie': null, 'X-Desk': null, Location: null,
    })) assert.equal(reply.headers.get(name), value ?? null, label + ' ' + name);
    const sent = await bytes(reply);
    if (method === 'HEAD') assert.equal(sent.length, 0, label);
    else if (want.text !== undefined) assert.deepEqual(sent, Buffer.from(want.text), label);
    if (method === 'HEAD' || want.status === 204) await emptyResponse(origin, method, '/guide.json', want.status, label);
    unchanged(label);
  }
  // Look after each write. A later DELETE could hide what a PUT created.
  for (const path of ['/new.json', '/lock.css']) for (const method of ['PUT', 'POST', 'PATCH', 'DELETE']) {
    await bytes(await send(origin, path, method));
    unchanged([who, method, path].join(' '));
    if (path === '/new.json') assert.equal((await send(origin, path, 'GET')).status, 404, who + ' ' + method);
  }

  // The handler makes a new cookie each time it runs. A stored one must match the build.
  const visitors = [];
  for (let visitor = 0; visitor < 2; visitor += 1) {
    const reply = await send(origin, '/ledger.json', 'GET', {});
    visitors.push({
      status: reply.status, cookie: reply.headers.get('Set-Cookie'), desk: reply.headers.get('X-Desk'),
      cache: reply.headers.get('Cache-Control'),
    });
    await bytes(reply);
  }
  const [first, second] = visitors;
  const runs = who.endsWith('-dev');
  const want = {
    status: runs || who === 'next' || who === 'astro' ? 200 : 404, desk: runs || who === 'next' ? 'synthetic' : null,
    cache: who === 'astro' ? 'public, max-age=0' : who === 'host' ? null : 'private, no-store',
  };
  for (const { cookie, ...rest } of visitors) {
    assert.deepEqual(rest, want, who + ' ledger');
    if (want.desk) assert.match(cookie, /^desk=[0-9a-f-]{36}$/);
    else assert.equal(cookie, null, who + ' ledger cookie');
  }
  if (who === 'next') assert.deepEqual([first.cookie, second.cookie], [stored, stored], 'the cookie of the build');
  else if (want.desk) assert.notEqual(first.cookie, second.cookie, who + ' ran the handler once');
  unchanged(who + ' ledger');
}

// This handler sets headers for one visitor. Nobody should do that in a prerendered file.
function addLedger(work) {
  const path = join(work, next ? 'app/ledger.json' : 'src/pages');
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, next ? 'route.js' : 'ledger.json.js'), 'export const '
    + (next ? "dynamic = 'force-static'" : 'prerender = true') + ";\nexport const GET = () => Response.json({ id: 'ledger' }, {\n"
    + "  headers: { 'Set-Cookie': 'desk=' + crypto.randomUUID(), 'X-Desk': 'synthetic', 'Cache-Control': 'private, no-store' },\n});\n");
}

const scratch = mkdtempSync(join(next ? join(root, '../next') : tmpdir(), '.file-'));
try {
  console.log(next ? 'next' : 'astro', pins[pin], 'Node', process.versions.node);
  const host = (dir, ...entry) => [join(root, 'file-host.mjs'), dir, join(root, 'file-rules.json'), ...entry];
  const native = join(scratch, 'native');
  for (const dir of ['app', 'public']) cpSync(join(root, dir), join(native, dir), { recursive: true });
  execFileSync(binary, ['build', 'initial'], { cwd: native, env });
  const published = join(native, 'release/public');
  await serve(binary, ['serve', 'initial'], native, origin => inspect(origin, 'redweft', [published]));
  await serve(process.execPath, host(published), native, origin => inspect(origin, 'host', [published]));
  console.log('redweft server and release/public behind the file host passed');

  async function build(name, settings) {
    const work = join(scratch, name);
    prepare(work);
    const exporting = settings.CANAL_EXPORT === '1';
    writeFileSync(join(work, 'links.mjs'), 'export const { group, snapshot } = '
      + JSON.stringify({ group: exporting ? '' : '/locks', snapshot: '/guide.json' }) + ';\n');
    if (exporting) rmSync(join(work, next ? 'app/locks' : 'src/pages/locks'), { recursive: true });
    addLedger(work);
    Object.assign(env, { CANAL_EXPORT: '0', CANAL_HOST: '' }, settings);
    const built = spawnSync(process.execPath, [cli, 'build'], { cwd: work, env, encoding: 'utf8', timeout: 180_000 });
    assert.ifError(built.error);
    assert.equal(built.status, 0, built.stdout + built.stderr);
    return work;
  }
  const work = await build('server', {});
  const dev = next ? [cli, 'dev', '-H', '127.0.0.1', '-p', '0'] : ['dev.mjs'];
  const start = next ? [cli, 'start', '-H', '127.0.0.1', '-p', '0'] : ['dist/server/entry.mjs'];
  const output = next ? ['.next/server/app', '.next/static', 'public'] : ['dist/client'];
  // Read the build's own record before the server starts.
  const kept = next && JSON.parse(readFileSync(join(work, '.next/server/app/ledger.json.meta'))).headers['set-cookie'];
  if (next) assert.match(kept, /^desk=[0-9a-f-]{36}$/);
  await serve(process.execPath, start, work,
    origin => inspect(origin, next ? 'next' : 'astro', output.map(dir => join(work, dir)), kept));
  await serve(process.execPath, dev, work, origin => inspect(origin, next ? 'next-dev' : 'astro-dev', [join(work, 'public')]));
  console.log(pin, 'development and production passed');

  const exported = await build('export', { CANAL_EXPORT: '1' });
  const out = join(exported, next ? 'out' : 'dist');
  assert.equal(readFileSync(join(out, 'ledger.json'), 'utf8'), '{"id":"ledger"}');
  await serve(process.execPath, host(out), exported, origin => inspect(origin, 'host', [out]));
  console.log(pin, 'export behind the file host passed');

  if (!next) {
    const hosted = await build('hosted', { CANAL_HOST: '1' });
    const client = join(hosted, 'dist/client');
    await serve(process.execPath, host(client, join(hosted, 'dist/server/entry.mjs')), hosted, async origin => {
      await inspect(origin, 'host', [client]);
      const before = inventory(client);
      // The adapter still answers the live endpoint and the page.
      assert.equal((await send(origin, '/locks/7', 'POST', { 'Content-Type': json })).status, 403);
      const closed = await send(origin, '/locks/7', 'POST');
      assert.equal(closed.status, 200);
      assert.deepEqual(await closed.json(), { id: '7', gate: 'closed', changed: true });
      assert.deepEqual(inventory(client), before);
      assert.deepEqual(await bytes(await send(origin, '/guide.json', 'GET')), Buffer.from(opening));
      const page = await send(origin, '/', 'GET');
      assert.equal(page.status, 200);
      assert((await page.text()).includes('<h1>Reed Lock</h1>'));
    });
    console.log(pin, 'adapter behind the file host passed');
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
