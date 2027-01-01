import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { cpus, homedir, loadavg, tmpdir, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { stopPreview } from '../astro/fixture.mjs';
import { reference } from '../endpoints/project.mjs';
import { table } from './table.mjs';
import { ports, shown, wanted } from './tides.mjs';

const [command, output] = process.argv.slice(2);
const plan = { check: { builds: 1, rounds: 0 }, measure: { builds: 6, rounds: 6 } }[command];
if (!plan || process.argv.length !== (command === 'check' ? 3 : 4)) {
  console.error('usage  node experiments/speed/compare.mjs check | measure RESULTS.json');
  process.exit(2);
}

// The server and the load client never share a processor. Builds use the processors of the server.
const serverCpus = '0-3', clientCpus = '4-7';
const warm = 4, seconds = 6, connections = [1, 32];
const root = import.meta.dirname, repository = resolve(root, '../..');
const scratch = mkdtempSync(join(tmpdir(), 'tides-'));
const folders = [scratch];
process.on('exit', () => { for (const work of folders) rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(1));
const pinned = (list, program, args) => ['taskset', ['-c', list, program, ...args]];
const progress = text => console.error(text);

// Run one program to its end and return its time in milliseconds.
function timed(program, args, cwd, env) {
  const start = performance.now();
  const run = spawnSync(...pinned(serverCpus, program, args), { cwd, env, encoding: 'utf8', timeout: 300_000 });
  const time = Math.round(performance.now() - start);
  assert.ifError(run.error);
  assert.equal(run.status, 0, program + ' ' + args.join(' ') + '\n' + run.stdout + run.stderr);
  return time;
}

const data = JSON.stringify(ports);
// Each clean build starts from an empty folder: new sources, no output and no cache of an earlier build.
function next() {
  const { project, env, cli } = reference('next', '');
  // Next.js finds its packages from a folder inside the project.
  const work = mkdtempSync(join(project, '.speed-'));
  folders.push(work);
  return {
    name: 'next', label: 'Next.js 16.5.3',
    build() {
      rmSync(work, { recursive: true, force: true });
      cpSync(join(root, 'next'), work, { recursive: true });
      cpSync(join(root, 'ports.js'), join(work, 'ports.js'));
      writeFileSync(join(work, 'package.json'), '{ "private": true }\n');
      writeFileSync(join(work, 'tides.json'), data);
      return { build: timed(process.execPath, [cli, 'build'], work, { ...env, RAYON_NUM_THREADS: '4' }) };
    },
    page: id => join(work, '.next/server/app', id ? `ports/${id}.html` : 'index.html'),
    server: [process.execPath, [cli, 'start', '-H', '127.0.0.1', '-p', '0'], work, env],
  };
}
function astro(pin, version) {
  const { project, env, cli } = reference(pin, '');
  const work = join(scratch, pin);
  return {
    name: pin, label: 'Astro ' + version,
    build() {
      rmSync(work, { recursive: true, force: true });
      cpSync(join(root, 'astro'), work, { recursive: true });
      cpSync(join(root, 'ports.js'), join(work, 'ports.js'));
      cpSync(join(project, 'package.json'), join(work, 'package.json'));
      symlinkSync(join(project, 'node_modules'), join(work, 'node_modules'), 'dir');
      writeFileSync(join(work, 'tides.json'), data);
      return { build: timed(process.execPath, [cli, 'build'], work, { ...env, RAYON_NUM_THREADS: '4' }) };
    },
    page: id => join(work, 'dist/client', id ? `ports/${id}/index.html` : 'index.html'),
    server: [process.execPath, ['dist/server/entry.mjs'], work, { ...env, NODE_ENV: 'production' }],
  };
}
function redweft() {
  const work = join(scratch, 'redweft'), packages = join(scratch, 'packages'), cache = join(scratch, 'cache');
  const env = { ...process.env, XDG_CACHE_HOME: cache };
  const caps = '[.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]';
  const sources = () => {
    rmSync(work, { recursive: true, force: true });
    mkdirSync(join(work, 'tides/src'), { recursive: true });
    cpSync(join(repository, 'redweft'), join(work, 'redweft'), { recursive: true });
    const text = readFileSync(join(repository, 'tests/src/tides.blood'), 'utf8');
    writeFileSync(join(work, 'tides/src/tides.blood'), text.replace('namespace integration.tides', 'namespace tides'));
    writeFileSync(join(work, 'tides/package.blood'), `Package {
    name: "tides"
    deps: [
        Dep { name: "redweft", caps: ${caps} }
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "html", source: .Blood, caps: [] }
    ]
}
`);
    writeFileSync(join(work, 'workspace.blood'), `Workspace {
    toolchain: "0.0.25"
    members: ["redweft", "tides"]
    grants: [
        Grant { via: ["http", "schedule"], caps: [.Clock] }
        Grant { via: ["http", "tls"], caps: [.Fs] }
        Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }
    ]
}
`);
    writeFileSync(join(work, 'tides.json'), data);
  };
  // The packages are ready before the clock starts, like node_modules on the other sides.
  // Take only the packages that `blood pkg fetch` installed, and no compiled code.
  const installed = join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'blood/v1/pkgs');
  if (!existsSync(installed)) throw Error('Run blood pkg fetch in the repository root first');
  // Blood uses another folder if its cache is open to other users.
  mkdirSync(join(cache, 'blood/v1'), { recursive: true, mode: 0o700 });
  cpSync(installed, join(cache, 'blood/v1/pkgs'), { recursive: true });
  sources();
  execFileSync('blood', ['pkg', 'lock', '--offline'], { cwd: work, env: { ...env, BLOOD_OFFLINE: '1' }, stdio: 'pipe' });
  const lock = readFileSync(join(work, 'package.lock'));
  cpSync(cache, packages, { recursive: true });
  return {
    name: 'redweft', label: 'Redweft',
    build() {
      sources();
      writeFileSync(join(work, 'package.lock'), lock);
      rmSync(cache, { recursive: true, force: true });
      cpSync(packages, cache, { recursive: true });
      const compile = timed('blood', ['build', 'tides.main', '--release', '--frozen', '-o', join(work, 'tides-server')], work, { ...env, BLOOD_OFFLINE: '1' });
      const pages = timed(join(work, 'tides-server'), ['build'], work, env);
      return { compile, pages, build: compile + pages };
    },
    page: id => join(work, 'release/public', id ? `ports/${id}/index.html` : 'index.html'),
    server: [join(work, 'tides-server'), ['serve'], work, env],
  };
}

// Compare every built page with the data.
function inspect(side) {
  for (const port of [undefined, ...ports]) {
    const page = readFileSync(side.page(port?.id), 'utf8');
    assert.equal(shown(page), wanted(port), `${side.name} ${port?.id ?? 'index'}`);
  }
}

// Sum the processor time of a server and its child processes, in clock ticks of 10 ms.
function ticks(pid) {
  let sum = 0;
  const parents = new Map();
  for (const entry of readdirSync('/proc')) if (/^\d+$/.test(entry)) {
    try {
      const fields = readFileSync(`/proc/${entry}/stat`, 'utf8').replace(/^.*\) /s, '').split(' ');
      parents.set(Number(entry), { parent: Number(fields[1]), used: Number(fields[11]) + Number(fields[12]) });
    } catch { /* The process ended. */ }
  }
  for (const [id, { used }] of parents) {
    for (let at = id; at; at = parents.get(at)?.parent) if (at === pid) { sum += used; break; }
  }
  return sum;
}

async function serve(side, check) {
  const [program, args, cwd, env] = side.server;
  const child = spawn(...pinned(serverCpus, program, args), { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const exit = once(child, 'exit'), kill = () => child.kill('SIGKILL');
  process.once('exit', kill);
  const lines = createInterface({ input: child.stdout });
  try {
    const ready = new Promise((resolve, reject) => {
      let origin;
      lines.on('line', raw => {
        const line = stripVTControlCharacters(raw);
        origin ??= line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (origin && (side.name !== 'next' || line.includes('Ready in'))) resolve(origin);
      });
      AbortSignal.timeout(30_000).onabort = () => reject(Error(side.name + ' gave no address'));
    });
    await check(await Promise.race([ready, exit.then(() => { throw Error(side.name + ' stopped'); })]), child.pid);
  } finally {
    lines.close();
    await stopPreview(child, exit);
    process.off('exit', kill);
  }
}

// 64 addresses for each kind of work. No two of them have the same reply.
const some = Array.from({ length: 64 }, (_, i) => ({ port: ports[i * 4], day: i % 28 + 1 }));
const requests = {
  static: ({ port }) => ({ path: `/ports/${port.id}/`, text: wanted(port) }),
  page: ({ port, day }) => ({ path: `/live/${port.id}/?day=${day}`, text: wanted(port, day) }),
  json: ({ port, day }) => ({
    path: `/api/ports/${port.id}/?day=${day}`,
    text: JSON.stringify({ id: port.id, name: port.name, day, tides: port.tides.filter(tide => tide.day === day) }),
  }),
};
const refused = ['/ports/nowhere/', '/live/nowhere/?day=3', '/live/' + ports[0].id + '/?day=29', '/live/' + ports[0].id + '/', '/api/ports/nowhere/?day=3', '/api/ports/' + ports[0].id + '/?day=0'];

// Ask twice for each address. The replies must be right, and the same bytes, before the load starts.
// Then ask the same port for its next day, so that a reply stored under the port alone is found.
async function verify(origin) {
  const targets = {}, bytes = {};
  for (const [kind, request] of Object.entries(requests)) {
    targets[kind] = [];
    for (const { port, day } of some) for (const extra of kind === 'static' ? [0] : [0, 1]) {
      const { path, text } = request({ port, day: (day - 1 + extra) % 28 + 1 });
      const bodies = [];
      for (let turn = 0; turn < 2; turn++) {
        const reply = await fetch(origin + path, { headers: { 'Accept-Encoding': 'identity' } });
        assert.equal(reply.status, 200, path);
        assert.match(reply.headers.get('content-type'), kind === 'json' ? /^application\/json/ : /^text\/html/, path);
        assert.equal(reply.headers.get('content-encoding'), null, path);
        bodies.push(Buffer.from(await reply.arrayBuffer()));
      }
      const body = bodies[0];
      assert(body.equals(bodies[1]), path + ' changed its bytes');
      assert.equal(kind === 'json' ? body.toString() : shown(body.toString()), text, path);
      if (!extra) targets[kind].push({ path, body: body.toString('base64') });
    }
    bytes[kind] = Math.round(targets[kind].reduce((sum, { body }) => sum + Buffer.byteLength(body, 'base64'), 0) / some.length);
  }
  for (const path of refused) {
    const reply = await fetch(origin + path);
    await reply.arrayBuffer();
    assert.equal(reply.status, 404, path);
  }
  return { targets, bytes };
}

async function load(origin, pid, targets, count) {
  const file = join(scratch, 'load.json');
  writeFileSync(file, JSON.stringify({ port: Number(new URL(origin).port), connections: count, warm, seconds, targets }));
  const client = spawn(...pinned(clientCpus, process.execPath, [join(root, 'load.mjs'), file]), { stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
  const exit = once(client, 'exit'), kill = () => client.kill('SIGKILL');
  process.once('exit', kill);
  let text = '', used = 0;
  client.stdout.on('data', part => { text += part; });
  client.on('message', word => { used = ticks(pid) - (word === 'stop' ? used : 0); });
  const [code] = await exit;
  process.off('exit', kill);
  assert.equal(code, 0, 'The load client failed');
  const found = JSON.parse(text);
  assert.equal(found.wrong, 0, 'The load got a wrong reply');
  return { ...found, serverMicros: Math.round(used * 10_000 / found.requests) };
}

const model = cpus()[0].model.trim();
const report = {
  version: 1, date: new Date().toISOString().slice(0, 10), node: process.versions.node,
  blood: execFileSync('blood', ['--version'], { encoding: 'utf8' }).trim(),
  machine: { processor: model, processors: cpus().length, memoryGiB: Math.round(totalmem() / 2 ** 30), kernel: readFileSync('/proc/version', 'utf8').split(' ')[2] },
  settings: { serverCpus, clientCpus, warm, seconds, ...plan }, bytes: {}, builds: [], loads: [],
};
if (output && existsSync(output)) throw Error(output + ' exists');
const sides = [next(), astro('baseline', '7.3.3'), astro('upgrade', '7.5.5'), redweft()];
const turn = round => round % 2 ? sides.toReversed() : sides;
const load1 = () => Math.round(loadavg()[0] * 10) / 10;

// The first build of each side only fills the file cache of the system. It is checked, not recorded.
for (const side of sides) {
  const first = side.build();
  inspect(side);
  await serve(side, async origin => { report.bytes[side.name] = (await verify(origin)).bytes; });
  progress(`${side.label}: all pages and replies are right. First build ${first.build} ms. Bytes ${JSON.stringify(report.bytes[side.name])}`);
}
if (command === 'measure') {
  for (let round = 0; round < plan.builds; round++) for (const side of turn(round)) {
    const before = load1(), steps = side.build();
    inspect(side);
    report.builds.push({ round, side: side.name, ...steps, load: before });
    progress(`build ${round + 1} ${side.name} ${JSON.stringify(steps)}`);
  }
  for (let round = 0; round < plan.rounds; round++) for (const side of turn(round)) await serve(side, async (origin, pid) => {
    const { targets } = await verify(origin);
    for (const kind of Object.keys(requests)) for (const count of connections) {
      const before = load1(), found = await load(origin, pid, targets[kind], count);
      report.loads.push({ round, side: side.name, kind, connections: count, ...found, load: before });
      progress(`load ${round + 1} ${side.name} ${kind} ${count} ${JSON.stringify(found)}`);
    }
  });
  console.log(table(report));
  writeFileSync(output, JSON.stringify(report, null, 1).replace(/\n {2,}|\n(?= [}\]])/g, ' ') + '\n', { flag: 'wx' });
}
