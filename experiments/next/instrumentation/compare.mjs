import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { Agent, get } from 'node:http';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { build, nextServer, serve } from '../servers.mjs';

const [name, binary] = process.argv.slice(2);
const native = name === 'redweft';
if (native ? !binary || process.argv.length !== 4 : name !== 'next' || process.argv.length !== 3) {
  console.error('usage  node instrumentation/compare.mjs next | redweft PATH_TO_SERVER');
  process.exit(2);
}
const root = import.meta.dirname, require = createRequire(import.meta.url);
const { engines, dependencies } = require('../package.json');
assert.equal(process.versions.node, engines.node);
const project = mkdtempSync(join(root, '../.run-'));
const at = file => join(project, file);
const read = file => statSync(at(file), { throwIfNoEntry: false })?.isFile() ? readFileSync(at(file), 'utf8') : '';
const lines = file => read(file).split('\n').filter(Boolean);
const report = { version: 1, name, node: process.versions.node, cases: {} };

// Every value with this word must stay out of the trace.
const secret = { Cookie: 'sid=private-cookie', Authorization: 'Bearer private-token', 'User-Agent': 'private-agent' };
let traces = 0;
const trace = () => '00-' + (++traces).toString(16).padStart(32, 'a') + '-' + traces.toString(16).padStart(16, 'b') + '-01';
const events = () => lines('events.jsonl').map(line => JSON.parse(line));
// Everything from the same request, and everything with the same trace. `facts` then needs both to agree.
const traceOf = event => event.traceId ?? event.traceparent?.slice(3, 35);
function of(parent) {
  const all = events(), ids = new Set(all.filter(event => event.event === 'request' && event.traceparent === parent).map(event => event.request_id));
  return all.filter(event => ids.has(event.request_id) || traceOf(event) === parent.slice(3, 35));
}

async function until(ready, what) {
  for (let i = 0; i < 500; i++) {
    const value = ready();
    if (value) return value;
    await delay(10);
  }
  assert.fail('No ' + what + ': ' + JSON.stringify([events().slice(-5), lines('rejected')]));
}
// A request ends with its close event. Next.js can end its last span later.
const ended = list => list.some(({ event }) => event === 'close') && (native || list.some(({ type }) => type === 'BaseServer.handleRequest'));
const closed = parent => until(() => ended(of(parent)) && of(parent), 'end of the request');
const send = (origin, path, parent, options = {}) => fetch(origin + path, {
  redirect: 'manual', signal: AbortSignal.timeout(20_000), ...options, headers: { ...secret, traceparent: parent, ...options.headers },
});

// Submit the form as a browser without scripts does.
async function submit(origin, parent, change, access) {
  const page = await (await fetch(origin + '/desk/', { signal: AbortSignal.timeout(20_000) })).text();
  const fields = [...page.matchAll(/<input[^>]*>/g)].map(([tag]) => [tag.match(/name="([^"]*)"/)[1], tag.match(/value="([^"]*)"/)?.[1] ?? '']);
  const body = native ? new URLSearchParams(fields) : new FormData();
  if (!native) for (const [key, value] of fields) body.append(key, value);
  body.set('note', 'private-note');
  body.set('change', change);
  return send(origin, '/desk/', parent, { method: 'POST', body, headers: { Origin: origin, ...(access && { 'X-Test-Access': 'keeper' }) } });
}

// Keep the facts that both collectors must report. Drop IDs and times after checking them.
function facts(list, parent) {
  const ids = new Set(list.map(event => event.request_id));
  assert.equal(ids.size, 1, 'One request has one ID');
  let last = 0;
  for (const event of list) {
    assert.equal(event.version, 1);
    if (event.event === 'span') {
      assert(event.duration_ns >= 0);
      assert.equal(traceOf(event), parent.slice(3, 35), 'The span has another trace');
      // The caller's span is the parent of the outer span, and an ancestor of each other one.
      const outer = native || event.type === 'BaseServer.handleRequest';
      assert.equal(outer ? event.parent_id ?? event.parentId : event.callerId, parent.slice(36, 52), 'The span has another parent');
      assert.notEqual(event.span_id ?? event.spanId, parent.slice(36, 52));
      if (native) assert.equal(event.traceparent.slice(36, 52), event.span_id);
    } else {
      assert.equal(event.traceparent, parent);
      assert(event.elapsed_ns >= last, 'Times go back');
      last = event.elapsed_ns;
    }
  }
  const found = list.map(brief);
  // The spans and the page cache event of Next.js have no fixed place.
  return native ? found : [found[0], ...found.slice(1).sort()];
}
function brief(event) {
  const mark = event.error ? 'failed' : 'ok', part = value => value ? ' ' + value : '';
  switch (event.event) {
    case 'request': return 'request ' + event.method + part(event.route);
    case 'span': return 'span ' + (event.type ? event.type + ' ' : '') + mark + part(event.route);
    case 'page_cache': return 'cache ' + (event.cache ?? (event.saved ? 'saved' : 'empty') + (event.refresh ? ', refresh' : ''));
    case 'response': return 'response ' + event.status + (event.level === 'error' ? ' error' : '');
    case 'stream_error': return 'region ' + event.region + ' failed';
    case 'close': return 'close ' + (event.reason ?? event.status) + (event.cancelled ? ', cancelled' : '');
    case 'error': assert.equal(event.parentMatches, true); return 'error ' + event.type + part(event.route) + (event.digest ? ', digest' : '');
  }
  assert.fail('Unknown event ' + event.event);
}
// What each request must leave in the trace.
const expected = native ? {
  page: [200, 'request GET /desk/', 'span ok', 'response 200', 'close closed'],
  'cache miss': [200, 'request GET /reading/{station}/', 'cache empty, refresh', 'span ok', 'response 200', 'close closed'],
  'cache hit': [200, 'request GET /reading/{station}/', 'cache saved', 'span ok', 'response 200', 'close closed'],
  endpoint: [200, 'request GET /api/gauge/{station}/', 'span ok', 'response 200', 'close closed'],
  'endpoint, unknown station': [404, 'request GET /api/gauge/{station}/', 'span ok', 'response 404', 'close closed'],
  'no route': [404, 'request GET', 'span ok', 'response 404', 'close closed'],
  'page fails': [500, 'request GET /desk/', 'span failed', 'response 500 error', 'close closed'],
  'endpoint fails': [500, 'request GET /api/gauge/{station}/', 'span failed', 'response 500 error', 'close closed'],
  'action, no access': [403, 'request POST /desk/', 'span ok', 'response 403', 'close closed'],
  'action fails': [503, 'request POST /desk/', 'span failed', 'response 503 error', 'close closed'],
  action: [303, 'request POST /desk/', 'span ok', 'response 303', 'close closed'],
  'read after the action': [200, 'request GET /reading/{station}/', 'cache empty, refresh', 'span ok', 'response 200', 'close closed'],
  'stream, ready': [200, 'request GET /watch/{mode}/', 'span ok', 'response 200', 'close closed'],
  'stream, fail': [200, 'request GET /watch/{mode}/', 'span ok', 'response 200', 'region 0 failed', 'close closed'],
  'stream, cancel': [200, 'request GET /watch/{mode}/', 'span ok', 'response 200', 'close peer_closed, cancelled'],
} : {
  page: [200, 'request GET', 'close 200', 'span AppRender.getBodyResult ok', 'span BaseServer.handleRequest ok /desk'],
  'cache miss': [200, 'request GET', 'cache MISS', 'close 200', 'span AppRender.getBodyResult ok', 'span BaseServer.handleRequest ok /reading/[station]'],
  'cache hit': [200, 'request GET', 'cache HIT', 'close 200', 'span BaseServer.handleRequest ok /reading/[station]'],
  endpoint: [200, 'request GET', 'close 200', 'span AppRouteRouteHandlers.runHandler ok', 'span BaseServer.handleRequest ok /api/gauge/[station]'],
  'endpoint, unknown station': [404, 'request GET', 'close 404', 'span AppRouteRouteHandlers.runHandler ok', 'span BaseServer.handleRequest ok /api/gauge/[station]'],
  'no route': [404, 'request GET', 'cache HIT', 'close 404', 'span BaseServer.handleRequest ok'],
  'page fails': [500, 'request GET', 'close 500', 'error render /desk, digest', 'span AppRender.getBodyResult failed', 'span BaseServer.handleRequest failed /desk'],
  'endpoint fails': [500, 'request GET', 'close 500', 'error route /api/gauge/[station]', 'span AppRouteRouteHandlers.runHandler failed', 'span BaseServer.handleRequest failed /api/gauge/[station]'],
  // An action has no span of its own here. Next.js reports its error as a render error.
  'action, no access': [303, 'request POST', 'close 303', 'span BaseServer.handleRequest ok /desk'],
  'action fails': [500, 'request POST', 'close 500', 'error render /desk/page', 'span BaseServer.handleRequest failed /desk'],
  action: [303, 'request POST', 'close 303', 'span BaseServer.handleRequest ok /desk'],
  'read after the action': [200, 'request GET', 'cache MISS', 'close 200', 'span AppRender.getBodyResult ok', 'span BaseServer.handleRequest ok /reading/[station]'],
  'stream, ready': [200, 'request GET', 'close 200', 'span AppRender.getBodyResult ok', 'span BaseServer.handleRequest ok /watch/[mode]'],
  'stream, fail': [200, 'request GET', 'close 200', 'error render /watch/[mode], digest', 'span AppRender.getBodyResult failed', 'span BaseServer.handleRequest ok /watch/[mode]'],
  'stream, cancel': [200, 'request GET', 'close 200, cancelled', 'span AppRender.getBodyResult ok', 'span BaseServer.handleRequest ok /watch/[mode]'],
};
function record(label, status, list, parent) {
  report.cases[label] = [status, ...facts(list, parent)];
  assert.deepEqual(report.cases[label], expected[label], label);
}
async function check(label, origin, path, status, options) {
  const parent = trace(), reply = await (typeof path === 'function' ? path(parent) : send(origin, path, parent, options));
  assert.equal(reply.status, status, label);
  const body = await reply.text();
  record(label, status, await closed(parent), parent);
  return { reply, body };
}

async function requests(origin) {
  await until(() => events().some(({ event }) => event === 'startup'), 'startup event');
  const starts = events().filter(({ event }) => event === 'startup');
  assert.equal(starts.length, 1);
  report.startupMilliseconds = Math.round(starts[0].elapsed_ns / 1e5) / 10;
  assert.match((await check('page', origin, '/desk/?private-query=1', 200)).body, /Gauge desk/);
  assert.match((await check('cache miss', origin, '/reading/7/', 200)).body, /120/);
  assert.match((await check('cache hit', origin, '/reading/7/', 200)).body, /120/);
  assert.deepEqual(lines('renders'), ['120']);
  assert.deepEqual(JSON.parse((await check('endpoint', origin, '/api/gauge/7/', 200)).body), { cm: 120 });
  await check('endpoint, unknown station', origin, '/api/gauge/private-station/', 404);
  await check('no route', origin, '/private-path/', 404);
  await check('page fails', origin, '/desk/', 500, { headers: { 'X-Test-Failure': '1' } });
  await check('endpoint fails', origin, '/api/gauge/7/', 500, { headers: { 'X-Test-Failure': '1' } });
  await check('action, no access', origin, parent => submit(origin, parent, 'raise', false), native ? 403 : 303);
  await check('action fails', origin, parent => submit(origin, parent, 'fail', true), native ? 503 : 500);
  assert.equal(read('reading').trim(), '120');
  await check('action', origin, parent => submit(origin, parent, 'raise', true), 303);
  assert.deepEqual([read('reading'), read('writes')], ['140', '1']);
  assert.match((await check('read after the action', origin, '/reading/7/', 200)).body, /140/);
}

// Three streams wait while other requests run. No event may carry another request's parent.
async function together(origin) {
  const modes = ['ready', 'fail', 'cancel'], open = {};
  for (const mode of modes) {
    const parent = trace(), stop = new AbortController();
    const reply = await send(origin, `/watch/${mode}/`, parent, { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20_000)]) });
    assert.equal(reply.status, 200);
    const reader = reply.body.getReader();
    let text = '';
    while (!text.includes('Waiting for gauge')) text += Buffer.from((await reader.read()).value).toString();
    open[mode] = { parent, stop, reader, text };
  }
  const parents = Array.from({ length: 24 }, trace), paths = ['/desk/', '/reading/7/', '/api/gauge/7/'], cases = ['page', 'cache hit', 'endpoint'];
  await Promise.all(parents.map(async (parent, i) => {
    const reply = await send(origin, paths[i % 3], parent);
    await reply.text();
    assert.equal(reply.status, 200);
  }));
  const ids = new Set();
  for (const [i, parent] of parents.entries()) {
    const list = await closed(parent);
    assert.deepEqual([200, ...facts(list, parent)], expected[cases[i % 3]], 'Parallel ' + cases[i % 3]);
    ids.add(list[0].request_id);
  }

  open.cancel.stop.abort();
  const cancelled = await closed(open.cancel.parent);
  assert.equal(cancelled.find(({ event }) => event === 'close').cancelled, true);
  for (const mode of modes) writeFileSync(at('release-' + mode), '');
  for (const mode of ['ready', 'fail']) {
    const { reader } = open[mode];
    for (let part = await reader.read(); !part.done; part = await reader.read()) open[mode].text += Buffer.from(part.value).toString();
    assert.equal(open[mode].text.includes('Live level 140 cm'), mode === 'ready');
  }
  await delay(300);
  for (const mode of modes) {
    const list = await closed(open[mode].parent);
    record('stream, ' + mode, 200, list, open[mode].parent);
    ids.add(list[0].request_id);
  }
  assert.equal(ids.size, parents.length + modes.length, 'Each request has its own ID');
  // React goes on with the work of a reader who has left.
  report.workAfterCancel = lines('completed').includes('cancel');
  assert.equal(report.workAfterCancel, !native);
  for (const mode of modes) rmSync(at('release-' + mode));
}

async function malformed(origin) {
  const count = events().length;
  for (const parent of ['private-parent', '00-' + '0'.repeat(32) + '-' + '1'.repeat(16) + '-01']) {
    await (await send(origin, '/api/gauge/7/', parent)).text();
  }
  const added = await until(() => { const list = events().slice(count); return list.filter(({ event }) => event === 'close').length === 2 && list; }, 'two close events');
  for (const event of added) if (event.event !== 'span') assert.equal(event.traceparent, null);
}

const start = (mode, inspect) => {
  if (native) return serve(resolve(binary), [mode], project, inspect);
  process.env.GAUGE_TRACE = mode;
  return nextServer(project, 'production', '', inspect);
};
function clean() {
  for (const file of ['events.jsonl', 'rejected']) rmSync(at(file), { recursive: true, force: true });
}

// One connection, one request at a time. Report the median of each run.
async function pace(origin) {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 }), times = [];
  const signal = AbortSignal.timeout(60_000);
  const once = () => new Promise((done, fail) => get(origin + '/api/gauge/7/', { agent, signal }, reply => {
    let size = 0;
    reply.on('data', chunk => { size += chunk.length; });
    reply.on('error', fail);
    reply.on('end', () => reply.complete && reply.statusCode === 200 && size > 5 ? done() : fail(Error('Wrong reply')));
  }).on('error', fail));
  try {
    for (let i = 0; i < 2500; i++) {
      const before = process.hrtime.bigint();
      await once();
      if (i >= 500) times.push(Number(process.hrtime.bigint() - before) / 1000);
    }
  } finally {
    agent.destroy();
  }
  return times.sort((a, b) => a - b)[times.length / 2];
}

try {
  cpSync(join(root, 'app'), at('app'), { recursive: true });
  writeFileSync(at('reading'), '120');
  if (!native) {
    for (const [pkg, pin] of Object.entries(dependencies)) assert.equal(require(pkg + '/package.json').version, pin, pkg);
    for (const file of ['instrumentation.js', 'collector.js', 'spans.js', 'next.config.mjs']) cpSync(join(root, file), at(file));
    Object.assign(process.env, { NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2' });
    build(project, 'production');
    clean();
  }
  await start('on', async origin => { await requests(origin); await together(origin); await malformed(origin); });
  assert(!read('events.jsonl').includes('private'), 'A private value is in the trace');

  // A folder in the place of the file makes every write fail. The application must not notice.
  clean();
  mkdirSync(at('events.jsonl'));
  await start('on', async origin => {
    await until(() => lines('rejected').includes('startup'), 'rejected startup event');
    for (const path of ['/desk/', '/reading/7/', '/api/gauge/7/']) assert.equal((await send(origin, path, trace())).status, 200);
    await until(() => lines('rejected').filter(event => event === 'close').length === 3, 'rejected events');
  });
  report.collectorFails = 'pages and endpoint answered 200';

  // Ask for a page as soon as the server says that it is ready.
  report.firstRequest = [];
  for (let i = 0; i < 5; i++) {
    clean();
    await start('on', async origin => {
      const parent = trace();
      await (await send(origin, '/desk/', parent)).text();
      await until(() => events().some(({ event }) => event === 'startup'), 'startup event');
      await delay(300);
      report.firstRequest.push([...new Set(of(parent).map(({ event }) => event))].sort().join(' '));
    });
  }

  // Next.js holds this request until `register` ends. Its spans are there, but a hook on the server can be too late.
  // That is a race, so both results are correct there.
  for (const found of report.firstRequest) assert((native ? ['close request response span'] : ['span', 'close request span']).includes(found), found);

  clean();
  await start('off', async origin => {
    for (const path of ['/desk/', '/reading/7/', '/api/gauge/7/']) assert.equal((await send(origin, path, trace())).status, 200);
  });
  assert(!existsSync(at('events.jsonl')) && !existsSync(at('rejected')));

  const pairs = { off: [], on: [] };
  for (let round = 0; round < 5; round++) for (const mode of round % 2 ? ['on', 'off'] : ['off', 'on']) {
    clean();
    pairs[mode].push(Math.round(await start(mode, pace)));
    assert.equal(events().length > 2500, mode === 'on');
  }
  const middle = list => [...list].sort((a, b) => a - b)[2];
  report.overhead = { unit: 'median microseconds for one request', ...pairs, added: middle(pairs.on) - middle(pairs.off) };
} finally {
  rmSync(project, { recursive: true, force: true });
}
console.log(JSON.stringify(report, null, 1));
