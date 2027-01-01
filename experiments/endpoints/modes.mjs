import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { expected } from './modes.expected.mjs';
import { reference } from './project.mjs';
import { closeGate } from './wire.mjs';

const [mode, executable] = process.argv.slice(2);
const native = mode === 'redweft';
if (!Object.hasOwn(expected, mode) || (native ? process.argv.length !== 4 : process.argv.length !== 3)) {
  console.error('usage  node experiments/endpoints/modes.mjs node | cache-components | edge | redweft PATH_TO_CANAL');
  process.exit(2);
}
const binary = native ? resolve(executable) : '';
const { root, project, env, cli, serve, prepare } = reference('next', binary);
const report = { version: 1, mode, node: process.versions.node, cases: {} };
const wrong = [];
function record(label, found) {
  report.cases[label] = found;
  try { assert.deepEqual(found, expected[mode][label], label); } catch (error) { wrong.push(error.message); }
}

const send = (origin, path, method = 'GET', headers = {}, body) => fetch(origin + path, {
  method, body, redirect: 'manual', signal: AbortSignal.timeout(20_000),
  headers: { Origin: origin, 'Accept-Encoding': 'identity', ...headers },
});
// One line for each reply. Leave out headers that no handler and no policy set.
async function line(origin, ...request) {
  const reply = await send(origin, ...request), text = await reply.text();
  const facts = ['content-type', 'allow', 'cache-control', 'x-lock', 'x-query', 'retry-after', 'x-nextjs-cache', 'x-nextjs-prerender']
    .map(name => [name, reply.headers.get(name)]).filter(([, value]) => value !== null).map(pair => pair.join('='));
  return [reply.status, ...facts, text].join(' | ');
}
// Two replies of one address, with the number in them as N. The second is N, N+1, later or its own text.
async function twice(origin, path) {
  const first = await line(origin, path);
  await new Promise(done => setTimeout(done, 20));
  const second = await line(origin, path), number = text => Number(text.match(/\d+(?=}$)/)?.[0]);
  const a = number(first), b = number(second);
  if (Number.isNaN(a)) return [first, second === first ? 'the same reply' : second];
  const put = (text, value) => text.replace(/\d+(?=}$)/, value);
  return [put(first, 'N'), put(second, b === a ? 'N' : b === a + 1 ? 'N+1' : b > a ? 'later' : String(b))];
}
const keeper = { 'X-Role': 'keeper', 'Content-Type': 'application/json' };

async function inspect(origin) {
  const get = path => line(origin, path);
  record('constant record', [await get('/guide.json'), await get('/locks/latest')]);
  // A handler that runs for each request counts up. A saved reply does not.
  // The number in a saved reply depends on the build.
  record('counter', await twice(origin, '/runs.json'));
  record('request data', [
    await line(origin, '/asked.json?from=log', 'GET', { 'X-Reader': 'ann' }),
    await line(origin, '/asked.json?from=map', 'GET', { 'X-Reader': 'bo' }),
  ]);
  record('parameter', [await get('/locks/7'), await get('/locks/7?from=log'), await get('/locks/8'), await get('/locks/9')]);
  const write = (body, headers = keeper) => line(origin, '/locks/7', 'POST', headers, body);
  record('refused writes', [await write('{"gate":"closed"}', { 'Content-Type': 'application/json' }),
    await write('gate', { ...keeper, 'Content-Type': 'text/plain' }), await write('{'), await write('{"gate":"ajar"}'), await get('/locks/7')]);
  const methods = {};
  for (const path of ['/guide.json', '/locks/latest', '/locks/7']) for (const method of ['HEAD', 'OPTIONS', 'PUT']) {
    methods[method + ' ' + path] = await line(origin, path, method);
  }
  record('methods', methods);
  const positions = async () => [await get('/gate.json'), ...native ? [] : [await get('/fresh.json')], await get('/locks/7')];
  record('before the write', await positions());
  // closeGate fails if the second line of the open stream arrives before the write.
  const replies = [];
  await closeGate(origin, '/locks/7', async () => { replies.push(await get('/locks/7')); }, async () => {
    replies.push(await write('{"gate":"closed"}'));
  });
  record('stream and write', replies);
  record('after the write', await positions());
  const again = await send(origin, '/locks/7', 'GET', { Accept: 'text/plain' });
  record('stream after the write', [again.status, await again.text()]);
}

// Next.js. Change only what a mode refuses, after a build of the unchanged routes.
const handlers = {
  'guide.json': "import { opening } from '../../lock.mjs';\n\nexport const dynamic = 'force-static';\nexport const GET = opening;\n",
  'runs.json': "export { counted as GET } from '../../lock.mjs';\n",
  'gate.json': "export { position as GET } from '../../lock.mjs';\n",
  'asked.json': "export { asked as GET } from '../../lock.mjs';\n",
  'fresh.json': "import { connection } from 'next/server';\nimport { position } from '../../lock.mjs';\n\nexport async function GET() { await connection(); return position(); }\n",
};
const own = { 'locks/[id]': 0, 'locks/latest': 0 };
// Handlers that one mode may refuse. Each gets its own build.
const probes = {
  'use cache': "async function log() { 'use cache'; return { log: 'kept' }; }\nexport const GET = async () => Response.json(await log());\n",
  'cached headers': "import { headers } from 'next/headers';\nasync function log() { 'use cache'; return (await headers()).get('X-Reader'); }\nexport const GET = async () => Response.json(await log());\n",
  'node:fs': "import { readFileSync } from 'node:fs';\nexport const GET = () => Response.json({ bytes: readFileSync('public/lock.css').length });\n",
  'clock': "export const GET = () => Response.json({ now: Date.now() });\n",
  'revalidate': "export const revalidate = 60;\nexport const GET = () => Response.json({ log: 'timed' });\n",
};

const reported = new Set();
function buildNext(work) {
  rmSync(join(work, '.next'), { recursive: true, force: true });
  const result = spawnSync(process.execPath, [cli, 'build'], { cwd: work, env, encoding: 'utf8', timeout: 180_000 });
  assert.ifError(result.error);
  const log = stripVTControlCharacters(result.stdout + result.stderr);
  const lines = [...new Set(log.split('\n').map(text => text.trim()))];
  // Every error, cause and warning, without the advice, the links and the number of errors.
  const clean = text => text.replace(/ (Please remove|Read more:|Learn more:|You can use the "nodejs").*/, '');
  const reasons = lines.filter(text => /^(\[cause\]: )?Error: /.test(text) && !text.startsWith('Error: Turbopack build failed')).map(clean);
  // A warning of an earlier build of this mode is not news.
  const warnings = lines.filter(text => /^(⚠|Warning:) /.test(text)).map(clean).filter(text => !reported.has(text)).sort();
  for (const text of warnings) reported.add(text);
  // The build lists each route that runs on Edge.
  const manifest = join(work, '.next/server/middleware-manifest.json');
  const onEdge = result.status ? {} : JSON.parse(readFileSync(manifest, 'utf8')).functions;
  const routes = Object.fromEntries([...log.matchAll(/^[┌├└] (\S) (\/\S*)/gm)].map(([, mark, path]) =>
    [path, (mark === '○' ? 'prerendered' : mark === 'ƒ' ? 'on demand' : mark) + (Object.hasOwn(onEdge, path + '/route') ? ', Edge' : '')]));
  delete routes['/_not-found'];
  return { status: result.status, reasons: [...reasons, ...warnings], routes, log };
}
const edge = source => source + "export const runtime = 'edge';\n";
const suffix = source => mode === 'edge' ? edge(source) : source;
const put = (work, name, source) => {
  mkdirSync(join(work, 'app', name), { recursive: true });
  writeFileSync(join(work, 'app', name, 'route.js'), source);
};

async function runNext(scratch) {
  const work = join(scratch, 'next');
  prepare(work);
  writeFileSync(join(work, 'links.mjs'), "export const { group, snapshot } = { group: '/locks', snapshot: '/guide.json' };\n");
  if (mode === 'cache-components') {
    const file = join(work, 'next.config.mjs'), text = readFileSync(file, 'utf8');
    assert(text.includes('cacheComponents: false'));
    writeFileSync(file, text.replace('cacheComponents: false', 'cacheComponents: true, partialPrefetching: true'));
    // This mode asks a page to say that it may wait for the request.
    const page = join(work, 'app/page.jsx');
    writeFileSync(page, readFileSync(page, 'utf8') + '\nexport const instant = false;\n');
  }
  for (const [name, source] of Object.entries(handlers)) put(work, name, suffix(source));
  for (const name of Object.keys(own)) put(work, name, suffix(readFileSync(join(root, 'next/app', name, 'route.js'), 'utf8')));
  const first = buildNext(work);
  record('build of the unchanged routes', [first.status, first.reasons, first.routes]);
  if (first.status) {
    put(work, 'guide.json', suffix(handlers['guide.json'].replace("export const dynamic = 'force-static';\n", '')));
    const second = buildNext(work);
    record('build without force-static', [second.status, second.reasons, second.routes]);
    assert.equal(second.status, 0, second.log);
  }
  await serve(process.execPath, [cli, 'start', '-H', '127.0.0.1', '-p', '0'], work, inspect);

  for (const [label, source] of Object.entries(probes)) {
    put(work, 'probe.json', suffix(source));
    const built = buildNext(work);
    const found = [built.status, built.reasons, built.routes['/probe.json'] ?? 'no route'];
    if (!built.status) await serve(process.execPath, [cli, 'start', '-H', '127.0.0.1', '-p', '0'], work, async origin => {
      found.push(...await twice(origin, '/probe.json'));
    });
    record('probe ' + label, found);
  }
  if (mode === 'edge') {
    // Both modes together.
    rmSync(join(work, 'app/probe.json'), { recursive: true });
    const file = join(work, 'next.config.mjs');
    writeFileSync(file, readFileSync(file, 'utf8').replace('cacheComponents: false', 'cacheComponents: true'));
    const both = buildNext(work);
    record('build with Cache Components too', [both.status, both.reasons]);
  }
}

async function runNative(scratch) {
  for (const dir of ['app', 'public']) cpSync(join(root, dir), join(scratch, dir), { recursive: true });
  const { routes } = JSON.parse(execFileSync(binary, ['build', 'modes'], { cwd: scratch, env, encoding: 'utf8' }));
  record('build of the unchanged routes', Object.fromEntries(routes.map(row => [row.method + ' ' + row.path, row.render])));
  await serve(binary, ['serve', 'modes'], scratch, inspect);
}

const scratch = mkdtempSync(join(native ? tmpdir() : project, '.canal-'));
try {
  await (native ? runNative(scratch) : runNext(scratch));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
console.log(JSON.stringify(report, null, 2));
assert.deepEqual(Object.keys(report.cases), Object.keys(expected[mode]), 'The list of cases differs');
assert.equal(wrong.length, 0, wrong.join('\n'));
