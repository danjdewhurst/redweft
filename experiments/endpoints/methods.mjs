import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pins, reference } from './project.mjs';
import { emptyResponse } from './wire.mjs';

const [pin, executable] = process.argv.slice(2);
if (process.argv.length !== 4 || !Object.hasOwn(pins, pin)) {
  console.error('usage  node experiments/endpoints/methods.mjs baseline|upgrade|next PATH_TO_CANAL');
  process.exit(2);
}
const binary = resolve(executable);
const { root, next, env, cli, serve, prepare } = reference(pin, binary);
const json = 'application/json';
const refused = 'Method Not Allowed\n';
const body = '{"gate":"closed"}';
const keeper = { 'Content-Type': json, 'X-Role': 'keeper' };

// What one server answers. "who" is redweft, redweft+options, next, astro or astro-dev.
// "signal" declares every method. The other kinds rely on what the server adds.
function expected(who, kind, method) {
  const native = who.startsWith('redweft');
  const read = method === 'GET' || method === 'HEAD';
  const html = who.startsWith('astro') ? 'text/html' : 'text/html; charset=utf-8';
  // Astro's dev server answers each OPTIONS before it looks for a route.
  if (who === 'astro-dev' && method === 'OPTIONS') return { status: 204 };
  if (kind === 'absent') return { status: 404, type: native ? 'text/plain' : html };
  if (read && kind === 'page') return { status: 200, type: html };
  if (read) {
    const lock = { live: 'live', literal: 'literal', file: 'build', signal: method === 'HEAD' ? 'probe' : 'signal' }[kind];
    return { status: 200, type: json, lock };
  }
  if (kind === 'signal') {
    const allow = 'GET, HEAD, OPTIONS';
    return method === 'OPTIONS' ? { status: 204, allow, lock: 'choices' } : { status: 405, type: 'text/plain', allow, text: refused };
  }
  if (native) {
    const allow = (kind === 'live' ? 'GET, HEAD, POST' : 'GET, HEAD') + (who === 'redweft' ? '' : ', OPTIONS');
    return who !== 'redweft' && method === 'OPTIONS' ? { status: 204, allow } : { status: 405, type: 'text/plain', allow, text: refused };
  }
  if (kind === 'page') return next && method === 'OPTIONS' ? { status: 400, text: '' } : { status: 200, type: html };
  if (!next) return { status: 404, type: html };
  if (method === 'OPTIONS') return { status: 204, allow: kind === 'live' ? 'GET, HEAD, OPTIONS, POST' : 'GET, HEAD, OPTIONS' };
  return { status: 405, text: '' };
}

async function inspect(origin, who, group) {
  const send = (path, method, headers = {}) => fetch(origin + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(20_000), headers: { Origin: origin, ...headers },
    body: ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : body,
  });
  const live = group + '/7';
  const gate = async () => (await (await send(live, 'GET')).json()).gate;
  const old = group === '/gates' ? '/locks' : '/gates';
  const targets = [
    [live, 'live'], [group + '/latest', 'literal'], [group + '/signal', 'signal'], [live + '/signal', 'signal'],
    ['/', 'page'], ['/absent', 'absent'], [old + '/7', 'absent'], [old + '/latest', 'absent'], [old + '/signal', 'absent'],
    [old + '/7/signal', 'absent'],
  ];
  // Issue 356 compares the file across adapters.
  if (who.startsWith('redweft')) targets.push([group === '/gates' ? '/chart.json' : '/guide.json', 'file']);

  // Every write carries the role and a valid change. Only POST to the live lock may use it.
  async function sweep(state) {
    for (const [path, kind] of targets) for (const method of ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      if (kind === 'live' && method === 'POST') continue;
      const reply = await send(path, method, method === 'GET' || method === 'HEAD' ? {} : keeper);
      const label = [who, method, path].join(' ');
      const want = expected(who, kind, method);
      assert.equal(reply.status, want.status, label);
      for (const [name, value] of Object.entries({ 'Content-Type': want.type, Allow: want.allow, 'X-Lock': want.lock })) {
        assert.equal(reply.headers.get(name), value ?? null, label + ' ' + name);
      }
      const text = await reply.text();
      if (want.text !== undefined) assert.equal(text, want.text, label);
      if (method === 'HEAD' || want.status === 204) {
        assert.equal(text, '', label);
        await emptyResponse(origin, method, path, want.status, label);
      }
    }
    assert.equal(await gate(), state, who + ' state after refused writes');
  }

  await sweep('open');
  if (who.startsWith('redweft')) {
    const preflight = await send(live, 'OPTIONS', { Origin: 'http://elsewhere.test', 'Access-Control-Request-Method': 'POST' });
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), null);
  }
  assert.equal((await send(live, 'POST', { 'Content-Type': json })).status, 403);
  assert.equal(await gate(), 'open');
  assert.deepEqual(await (await send(live, 'POST', keeper)).json(), { id: '7', gate: 'closed', changed: true });
  await sweep('closed');
}

// Both references export the same four functions from lock.mjs.
function addSignals(work) {
  const dir = join(work, next ? 'app/locks' : 'src/pages/locks');
  const refusals = next ? ['POST', 'PUT', 'PATCH', 'DELETE'] : ['ALL'];
  const names = ['signal as GET', 'probe as HEAD', 'choices as OPTIONS', ...refusals.map(name => 'refuse as ' + name)];
  for (const [file, up] of [['signal', '../../../'], ['[id]/signal', '../../../../']]) {
    const path = join(dir, file + (next ? '/route.js' : '.js'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'export { ' + names.join(', ') + " } from '" + up + "lock.mjs';\n");
  }
}

const scratch = mkdtempSync(join(next ? join(root, '../next') : tmpdir(), '.method-'));
try {
  console.log(next ? 'next' : 'astro', pins[pin], 'Node', process.versions.node);
  const work = join(scratch, 'reference');
  prepare(work);
  addSignals(work);
  for (const [edition, group, snapshot] of [['signals', '/locks', '/guide.json'], ['signals-moved', '/gates', '/chart.json']]) {
    const native = join(scratch, edition);
    for (const dir of ['app', 'public']) cpSync(join(root, dir), join(native, dir), { recursive: true });
    execFileSync(binary, ['build', edition], { cwd: native, env });
    await serve(binary, ['serve', edition], native, origin => inspect(origin, 'redweft', group));
    await serve(binary, ['methods', edition], native, origin => inspect(origin, 'redweft+options', group));

    const pages = join(work, next ? 'app' : 'src/pages');
    if (group === '/gates') renameSync(join(pages, 'locks'), join(pages, 'gates'));
    writeFileSync(join(work, 'links.mjs'), 'export const { group, snapshot } = ' + JSON.stringify({ group, snapshot }) + ';\n');
    const dev = next ? [cli, 'dev', '-H', '127.0.0.1', '-p', '0'] : ['dev.mjs'];
    await serve(process.execPath, dev, work, origin => inspect(origin, next ? 'next' : 'astro-dev', group));
    const built = spawnSync(process.execPath, [cli, 'build'], { cwd: work, env, encoding: 'utf8', timeout: 180_000 });
    assert.ifError(built.error);
    assert.equal(built.status, 0, built.stdout + built.stderr);
    const start = next ? [cli, 'start', '-H', '127.0.0.1', '-p', '0'] : ['dist/server/entry.mjs'];
    await serve(process.execPath, start, work, origin => inspect(origin, next ? 'next' : 'astro', group));
    console.log(pin, 'dev and production vs redweft ·', group, 'passed');
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
