import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pins, reference } from './project.mjs';

const [pin, executable] = process.argv.slice(2);
if (process.argv.length !== 4 || !Object.hasOwn(pins, pin)) {
  console.error('usage  node experiments/endpoints/slashes.mjs baseline|upgrade|next PATH_TO_CANAL');
  process.exit(2);
}
const binary = resolve(executable);
const { root, next, env, cli, serve, prepare } = reference(pin, binary);
const query = '?from=log&tag=a&tag=b%26c';
const json = { 'Content-Type': 'application/json' };
const anonymous = { method: 'POST', body: '{"gate":"closed"}', headers: json };
const keeper = { ...anonymous, headers: { ...json, 'X-Role': 'keeper' } };

// Follow by hand, like a browser. After 301 a POST becomes a GET without its body.
// After 308 it repeats the method and body.
async function follow(origin, path, { method = 'GET', headers = {}, body } = {}) {
  const hops = [];
  for (let url = path; hops.length < 4;) {
    const reply = await fetch(origin + url, {
      method, body, headers: { Origin: origin, ...headers }, redirect: 'manual', signal: AbortSignal.timeout(10_000),
    });
    const text = await reply.text();
    const location = reply.headers.get('Location');
    hops.push(location ? reply.status + ' ' + location : String(reply.status));
    if (!location) return { hops, status: reply.status, method, text };
    assert.match(location, /^\/(?!\/)/, 'redirect off the origin from ' + url);
    if (method === 'POST' && reply.status < 307) {
      method = 'GET';
      body = undefined;
      headers = {};
    }
    url = location;
  }
  assert.fail('redirect loop from ' + path + ': ' + hops.join(' > '));
}

// The hops that one product gives one request. "slash" is the spelling the client sent.
function expected(who, policy, base, method, path, slash, search) {
  const astro = who === 'astro';
  const file = /\.\w+$/.test(path);
  const home = path === '';
  const known = file || home || /^\/(locks\/(7|latest)|log\/4|diary\/4)$/.test(path);
  const end = verb => {
    if (!known) return '404';
    if (verb === 'PUT') return astro ? '404' : '405';
    if (verb === 'POST' && file) return astro ? '200' : '405';
    return verb === 'POST' ? '403' : '200';
  };
  // An HTTP client always sends at least one slash, so an unmounted home has one spelling.
  if (home && !base) return [end(method)];
  const wanted = policy === 'add' && !file ? '/' : '';
  if (policy === 'keep') {
    // Each URL has the one spelling of its declaration. The mount root accepts both.
    const declared = /^\/(log|diary)\//.test(path) ? '/' : '';
    return [home || slash === declared ? end(method) : '404'];
  }
  if (policy === 'both') return [file && slash && who !== 'next' ? '404' : end(method)];
  if (slash === wanted) return [end(method)];
  if (astro && policy === 'add' && file) return ['404'];
  const permanent = astro && (method === 'GET' || policy === 'add') ? 301 : 308;
  const then = permanent === 301 && method === 'POST' ? 'GET' : method;
  return [permanent + ' ' + base + path + wanted + search, end(then)];
}

const gate = async (origin, path) => JSON.parse((await follow(origin, path)).text).gate;

async function inspect(origin, who, policy, base) {
  const check = async (method, path, slash, search, init = { method }) => {
    const reply = await follow(origin, base + path + slash + search, init);
    assert.deepEqual(reply.hops, expected(who, policy, base, method, path, slash, search),
      [who, policy, base, method, path + slash].join(' '));
    return reply;
  };
  const live = base + '/locks/7' + (policy === 'add' ? '/' : '');
  for (const slash of ['', '/']) {
    for (const search of ['', query]) {
      const known = { '/locks/7': '"gate":"open"', '/locks/latest': '{"id":"latest"}', '/log/4': '{"id":"latest"}',
        '/guide.json': '{"id":"7","gate":"open"}', '/lock.css': 'max-width', '/diary/4': 'Log page', '': 'Reed Lock' };
      for (const [path, text] of Object.entries(known)) {
        const reply = await check('GET', path, slash, search);
        if (reply.status === 200) assert(reply.text.includes(text), path);
      }
      for (const path of ['/gates/7', '/locks/7/8']) await check('GET', path, slash, search);
      await check('PUT', '/locks/7', slash, search, { ...keeper, method: 'PUT' });
      await check('POST', '/guide.json', slash, search, keeper);
      await check('POST', '/locks/7', slash, search, anonymous);
      assert.equal(await gate(origin, live), 'open', 'a write without the role');
    }
  }
  const double = (await follow(origin, base + '//locks/7//')).status;
  if (who === 'redweft') assert.equal(double, 400);
  // The Astro adapter also answers outside its base path. A proxy must reject these.
  if (base) for (const slash of ['', '/']) {
    assert.equal((await follow(origin, '/locks/7' + slash)).status, who === 'astro' ? 200 : 404);
  }

  // Send the real write to the redirected spelling first. Trust a fresh read, not the 200.
  const other = policy === 'add' ? '' : '/';
  const first = await follow(origin, base + '/locks/7' + other + query, keeper);
  const lost = who === 'astro' && policy === 'add';
  assert.equal(first.status, policy === 'keep' ? 404 : 200);
  assert.equal(first.method, lost ? 'GET' : 'POST');
  assert.equal(await gate(origin, live), lost || policy === 'keep' ? 'open' : 'closed');
  const second = await follow(origin, live + query, keeper);
  assert.deepEqual(JSON.parse(second.text), { id: '7', gate: 'closed', changed: lost || policy === 'keep' });
  assert.equal(await gate(origin, live), 'closed');
  assert.equal(JSON.parse((await follow(origin, base + '/guide.json')).text).gate, 'open');
}

// After the move, both old spellings are missing for reads and writes.
async function retired(origin, base, group) {
  for (const old of ['/locks', '/gates'].filter(path => path !== group)) {
    for (const slash of ['', '/']) for (const init of [{}, keeper]) {
      assert.equal((await follow(origin, base + old + '/7' + slash + query, init)).status, 404, old + slash);
    }
  }
  if (group) for (const slash of ['', '/']) assert.equal(await gate(origin, base + group + '/7' + slash), 'open');
}

// The "apart" edition adds one endpoint and one page with a parameter.
function addPair(work) {
  const dir = join(work, next ? 'app' : 'src/pages');
  for (const folder of ['log', 'diary']) mkdirSync(join(dir, folder, next ? '[day]' : ''), { recursive: true });
  writeFileSync(join(dir, 'log/[day]' + (next ? '/route.js' : '.js')),
    "import { latest } from '../../../lock.mjs';\nexport const GET = latest;\n");
  writeFileSync(join(dir, 'diary/[day]' + (next ? '/page.jsx' : '.astro')), next
    ? 'export default async function Page({ params }) { return <h1>Log page {(await params).day}</h1>; }\n'
    : '<h1>Log page {Astro.params.day}</h1>\n');
}

async function visit(work, group, check) {
  writeFileSync(join(work, 'links.mjs'), 'export const { group, snapshot } = '
    + JSON.stringify({ group, snapshot: '/guide.json' }) + ';\n');
  const built = spawnSync(process.execPath, [cli, 'build'], { cwd: work, env, encoding: 'utf8', timeout: 180_000 });
  assert.ifError(built.error);
  assert.equal(built.status, 0, built.stdout + built.stderr);
  await serve(process.execPath, next ? [cli, 'start', '-H', '127.0.0.1', '-p', '0'] : ['dist/server/entry.mjs'], work, check);
}

// Next needs its project inside the directory that holds node_modules.
const scratch = mkdtempSync(join(next ? join(root, '../next') : tmpdir(), '.slash-'));
try {
  console.log(next ? 'next' : 'astro', pins[pin], 'Node', process.versions.node);
  const native = edition => join(scratch, 'native', edition);
  for (const edition of ['apart', 'moved', 'removed']) {
    for (const dir of ['app', 'public']) cpSync(join(root, dir), join(native(edition), dir), { recursive: true });
    mkdirSync(join(native(edition), 'app/diary/[day]'), { recursive: true });
    writeFileSync(join(native(edition), 'app/diary/[day]/page.md'), '');
    execFileSync(binary, ['build', edition], { cwd: native(edition), env });
  }
  for (const base of ['', '/canal']) for (const policy of ['keep', 'remove', 'add', 'both']) {
    const at = policy + ' ' + (base || '/');
    const run = (edition, check) => serve(binary, ['slashes', edition, policy, base], native(edition), check);
    await run('apart', origin => inspect(origin, 'redweft', policy, base));
    // Neither reference can require the spelling of each declaration.
    if (policy === 'keep') {
      console.log('redweft ·', at, 'passed');
      continue;
    }
    await run('moved', origin => retired(origin, base, '/gates'));
    await run('removed', origin => retired(origin, base, ''));
    Object.assign(env, { CANAL_SLASH: policy, CANAL_BASE: base });
    const work = join(scratch, policy + (base && '-base'));
    prepare(work);
    addPair(work);
    await visit(work, '/locks', origin => inspect(origin, next ? 'next' : 'astro', policy, base));
    const pages = join(work, next ? 'app' : 'src/pages');
    renameSync(join(pages, 'locks'), join(pages, 'gates'));
    await visit(work, '/gates', origin => retired(origin, base, '/gates'));
    console.log(pin, 'vs redweft ·', at, 'passed');
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
