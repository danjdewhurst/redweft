import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { build, nextServer, serve } from '../servers.mjs';

const [name, binary] = process.argv.slice(2);
const native = name === 'redweft';
if (native ? !binary || process.argv.length !== 4 : name !== 'next' || process.argv.length !== 3) {
  console.error('usage  node after/compare.mjs next | redweft PATH_TO_SERVER');
  process.exit(2);
}
const root = import.meta.dirname, require = createRequire(import.meta.url);
const { engines, dependencies } = require('../package.json');
assert.equal(process.versions.node, engines.node);
const project = mkdtempSync(join(root, '../.run-'));
const at = file => join(project, file);
const events = () => readFileSync(at('events'), 'utf8').split('\n').filter(Boolean);
const report = { version: 1, name, node: process.versions.node, cases: {} };

const clean = () => { for (const file of ['events', 'problems']) writeFileSync(at(file), ''); rmSync(at('ring'), { force: true }); };
// Redweft's log of failed, slow and cancelled work. Next.js prints an error to stderr, which this script does not read.
const problems = () => readFileSync(at('problems'), 'utf8').split('\n').filter(Boolean);
const send = (origin, path, options = {}) => fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(20_000), ...options });
const start = inspect => native ? serve(resolve(binary), [], project, inspect) : nextServer(project, 'production', '', inspect);
async function until(ready, what) {
  for (let i = 0; i < 800; i++) {
    if (ready()) return;
    await delay(10);
  }
  assert.fail('No ' + what + ': ' + JSON.stringify(events()));
}
// Work is complete when its last line is there. Then wait to see that nothing else comes.
async function settled(last) {
  await until(() => events().includes(last), last);
  await delay(300);
  return events();
}
function record(label, found, redweft, next) {
  report.cases[label] = found;
  assert.deepEqual(found, native ? redweft : next, label);
}

// The browser's form post without scripts. Next.js needs the hidden fields of its form.
async function submit(origin) {
  if (native) return send(origin, '/desk/', { method: 'POST', headers: { Origin: origin } });
  const body = new FormData();
  for (const [tag] of (await (await send(origin, '/desk/')).text()).matchAll(/<input[^>]*>/g)) {
    body.append(tag.match(/name="([^"]*)"/)[1], tag.match(/value="([^"]*)"/)?.[1] ?? '');
  }
  return send(origin, '/desk/', { method: 'POST', body, headers: { Origin: origin } });
}

// The reply must be complete while delayed work still has at least 400 ms to do.
async function check(origin, label, ask, status, last, redweft, next = redweft, problem = '') {
  clean();
  const reply = await (typeof ask === 'string' ? send(origin, ask) : ask(origin));
  await reply.text();
  assert(!events().some(line => line.startsWith('done')), label + ': the reply waited for the work');
  assert.equal(reply.status, status, label);
  record(label, [status, ...await settled(last)], [status, ...redweft], [status, ...next]);
  if (native) assert.deepEqual(problems(), problem ? [problem] : [], label);
}

async function requests(origin) {
  for (const [label, path, status] of [
    ['page', '/page/ok/', 200], ['page not found', '/page/missing/', 404], ['page redirects', '/page/moved/', 307], ['page fails', '/page/broken/', 500],
    ['endpoint', '/api/ok/', 200], ['endpoint fails', '/api/broken/', 500],
  ]) {
    const mode = path.split('/')[2];
    await check(origin, label, path, status, 'done ' + mode, ['start ' + mode, 'done ' + mode]);
  }
  // The second callback is shorter than the first.
  await check(origin, 'two callbacks', '/api/two/', 200, native ? 'done second' : 'done first',
    ['start first', 'done first', 'start second', 'done second'], ['start first', 'start second', 'done second', 'done first']);
  await check(origin, 'a callback fails', '/api/failing/', 200, 'done next', ['start failing', 'start next', 'done next'], undefined, 'after_failed failing');

  // The write is complete before the callback starts, and the callback's failure does not change it.
  assert.equal(readFileSync(at('level'), 'utf8'), '1');
  await check(origin, 'action', submit, 303, 'start action 2', ['start action 2'], undefined, 'after_failed action');
  assert.equal(readFileSync(at('level'), 'utf8'), '2');
  assert.equal((await send(origin, '/page/ok/')).status, 200);
  await settled('done ok');
}

async function open(origin) {
  clean();
  const stop = new AbortController();
  const reply = await send(origin, '/page/stream/', { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20_000)]) });
  const reader = reply.body.getReader();
  let text = '';
  const read = async done => {
    while (!done(text)) {
      const part = await reader.read();
      if (part.done) return text;
      text += Buffer.from(part.value).toString();
    }
  };
  await read(text => text.includes('Waiting for the bell'));
  assert(text.includes('Waiting for the bell') && !text.includes('The bell rang'), 'The stream did not wait');
  await delay(300);
  assert.deepEqual(events(), [], 'Work started while the stream waited');
  return { stop, read };
}
async function streams(origin) {
  const whole = await open(origin);
  writeFileSync(at('ring'), '');
  assert((await whole.read(() => false)).includes('The bell rang'));
  assert(!events().some(line => line.startsWith('done')), 'The end of the stream waited for the work');
  record('stream', await settled('done stream'), ['start stream', 'done stream'], ['start stream', 'done stream']);

  // This reader leaves. The bell rings only later.
  const left = await open(origin);
  left.stop.abort();
  await delay(1000);
  const early = events();
  writeFileSync(at('ring'), '');
  record('reader leaves', [early.length ? 'before the bell' : 'after the bell', ...await settled('done stream')],
    ['before the bell', 'start stream, reader left', 'done stream'], ['before the bell', 'start stream', 'done stream']);
}

// Stop the server while work runs. Next.js ends its own stop with 143. A signal name here means a hard stop.
// Report how the process ended, what the work did and how long the stop took.
async function stopped(label, path, signal, redweft, next) {
  clean();
  let before, process;
  await start(async (origin, server) => {
    process = server;
    await (await send(origin, path)).text();
    await until(() => events().length, 'start of the work');
    assert.equal(events().length, 1, 'The work ended before the stop');
    before = Date.now();
    if (signal) server.kill(signal);
  });
  report.stopMilliseconds = { ...report.stopMilliseconds, [label]: Date.now() - before };
  await delay(500);
  record(label, [process.signalCode ?? process.exitCode, ...events()], redweft, next);
}

try {
  cpSync(join(root, 'app'), at('app'), { recursive: true });
  clean();
  writeFileSync(at('level'), '1');
  if (!native) {
    for (const [pkg, pin] of Object.entries(dependencies)) assert.equal(require(pkg + '/package.json').version, pin, pkg);
    for (const file of ['work.js', 'next.config.mjs']) cpSync(join(root, file), at(file));
    Object.assign(process.env, { NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2' });
    build(project, 'production');
    // A static page runs its work in the build, without a request.
    record('build', events(), [], ['start static', 'done static']);
  }
  await start(async origin => { await requests(origin); await streams(origin); });
  // Nothing ran twice, and nothing was lost, in the whole run.
  if (native) assert.equal(events().at(-1), 'finished 12, failed 2, timed out 0, cancelled 0, dropped 0');
  if (!native) await start(async origin => {
    // The page is old, so this request starts a new render. The next one gets the saved page.
    await delay(4500);
    await check(origin, 'static page, old', '/static/', 200, 'done static', [], ['start static', 'done static']);
    clean();
    await (await send(origin, '/static/')).text();
    await delay(500);
    record('static page, saved', events(), [], []);
  });

  // Redweft gives one job 1 s here, and 0.6 s after a stop. `maxDuration` is 1 s in the Next.js endpoint.
  clean();
  await start(async origin => {
    await (await send(origin, '/api/long/')).text();
    await (await send(origin, '/api/ok/')).text();
    await delay(3200);
    record('work over the limit', events(), ['start long', 'start ok', 'done ok'], ['start long', 'start ok', 'done ok', 'done long']);
    if (native) assert.deepEqual(problems(), ['after_timeout long']);
  });
  if (native) assert.equal(events().at(-1), 'finished 1, failed 0, timed out 1, cancelled 0, dropped 0');
  await stopped('stop, short work', '/page/ok/', '', [0, 'start ok', 'done ok', 'finished 1, failed 0, timed out 0, cancelled 0, dropped 0'], [143, 'start ok', 'done ok']);
  await stopped('stop, long work', '/api/long/', '', [0, 'start long', 'finished 0, failed 0, timed out 0, cancelled 1, dropped 0'], [143, 'start long', 'done long']);
  if (native) assert.deepEqual(problems(), ['after_cancelled long']);
  await stopped('hard stop', '/page/ok/', 'SIGKILL', ['SIGKILL', 'start ok'], ['SIGKILL', 'start ok']);
  // A new process does not know about the lost work.
  await start(async origin => {
    await delay(1000);
    record('after a hard stop', events(), ['start ok'], ['start ok']);
    assert.equal((await send(origin, '/page/missing/')).status, 404);
  });
} finally {
  rmSync(project, { recursive: true, force: true });
}
assert(!existsSync(project));
console.log(JSON.stringify(report, null, 1));
