import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { stopPreview } from '../astro/fixture.mjs';
import { initial, moved, removed, opening, inspect, keyboard } from './wire.mjs';

const root = import.meta.dirname;
const pins = { baseline: '7.3.3', upgrade: '7.5.5', next: '16.5.3' };
const [pin, executable] = process.argv.slice(2);
if (process.argv.length !== 4 || !Object.hasOwn(pins, pin)) {
  console.error('usage  node experiments/endpoints/check.mjs baseline|upgrade|next PATH_TO_CANAL');
  process.exit(2);
}
const binary = resolve(executable);
const next = pin === 'next';
const engine = next ? 'next' : 'astro';
const project = resolve(root, '..', next ? 'next' : 'astro/' + pin);
const require = createRequire(join(project, 'package.json'));
const env = {
  ...process.env, RAYON_NUM_THREADS: '2', ASTRO_TELEMETRY_DISABLED: '1', NEXT_TELEMETRY_DISABLED: '1',
  HOST: '127.0.0.1', PORT: '0', CANAL_EXPORT: '0', TZ: 'UTC',
};
const cli = join(project, 'node_modules', next ? 'next/dist/bin/next' : 'astro/bin/astro.mjs');
const capture = process.env.CAPTURE_DIR;
const css = readFileSync(join(root, 'public/lock.css'));
const read = path => JSON.parse(readFileSync(path));
const stages = { collision: initial, initial, moved, removed };

function versions() {
  assert.equal(process.versions.node, '26.15.1');
  assert.equal(execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(), '11.21.3');
  const lock = require('./package-lock.json').packages;
  const installed = name => require('./node_modules/' + name + '/package.json').version;
  for (const [name, version] of Object.entries({ ...lock[''].dependencies, ...lock[''].devDependencies })) {
    assert.equal(lock['node_modules/' + name].version, version, name);
    assert.equal(installed(name), version, name);
  }
  assert.equal(installed(engine), pins[pin]);
  assert.equal(installed('playwright'), '1.66.1');
  if (next) {
    assert.equal(installed('react'), '19.3.1');
    assert.equal(installed('react-dom'), '19.3.1');
  } else assert.equal(installed('@astrojs/node'), '11.1.15');
}

async function serve(program, args, cwd, check) {
  const child = spawn(program, args, { env, cwd, stdio: ['ignore', 'pipe', 'inherit'] });
  const exit = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  try {
    const ready = new Promise((resolve, reject) => {
      let origin;
      lines.on('line', raw => {
        const line = stripVTControlCharacters(raw);
        origin ??= line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (origin && (program === binary || !next || line.includes('Ready in'))) resolve(origin);
      });
      AbortSignal.timeout(30_000).onabort = () => reject(Error('No loopback origin from ' + program));
    });
    await check(await Promise.race([ready, exit.then(() => { throw Error('Preview stopped during startup'); })]));
  } finally {
    lines.close();
    await stopPreview(child, exit);
  }
}

function files(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true }).flatMap(entry => {
    if (entry.isDirectory()) return [];
    assert(entry.isFile(), entry.name);
    return [join(entry.parentPath, entry.name).slice(root.length)];
  }).sort();
}

function publicFiles(dir, book, extra = []) {
  assert.deepEqual(files(dir), ['/lock.css', ...extra, ...(book.snapshot ? [book.snapshot] : [])].sort());
  assert.deepEqual(readFileSync(join(dir, 'lock.css')), css);
  if (book.snapshot) assert.equal(readFileSync(join(dir, book.snapshot), 'utf8'), JSON.stringify(opening));
}

function checkPublished(dir, published, book) {
  for (const file of published) {
    const bytes = readFileSync(join(dir, file));
    assert(!bytes.includes('keeper_required') && !bytes.includes('gate_offline'), 'live handler in ' + file);
    for (const old of [initial, moved]) {
      if (book.group !== old.group) assert(!bytes.includes(old.group + '/7'), 'retired live link in ' + file);
      if (book.snapshot !== old.snapshot) assert(!bytes.includes(old.snapshot), 'retired link in ' + file);
    }
  }
}

function nativeBuild(work, stage, book) {
  function run(cmd, edition, status = 0, reason) {
    const proc = spawnSync(binary, [cmd, edition], { cwd: work, env, encoding: 'utf8', timeout: 10_000 });
    assert.ifError(proc.error);
    assert.equal(proc.status, status, proc.stderr);
    if (reason) {
      assert.equal(proc.stdout, '');
      assert.match(proc.stderr, reason);
    } else assert.equal(proc.stderr, '');
    return proc.stdout;
  }
  run('inspect', 'unknown', 2, /^usage  /);
  const description = run('inspect', stage);
  const release = join(work, 'release');
  assert(!existsSync(release));
  assert.equal(run('build', stage), description);
  run('build', stage, 1, /^deployment_exists  /);
  if (stage === 'initial') run('serve', 'moved', 1, /^deployment_manifest  /);
  assert.equal(readFileSync(join(release, 'routes.json'), 'utf8'), description);
  const { version, routes } = JSON.parse(description);
  assert.equal(version, 1);
  const expected = book.group ? [
    ['canal.show', 'GET', book.group + '/{id}'], ['canal.close', 'POST', book.group + '/{id}'],
    ['canal.latest', 'GET', book.group + '/latest'],
  ] : [];
  if (stage === 'collision') expected.push(['canal.cover', 'GET', '/']);
  for (const file of ['/lock.css', book.snapshot].filter(Boolean)) expected.push(['canal.public:' + file, 'GET', file]);
  assert.deepEqual(routes.map(row => [row.id, row.method, row.path]), expected);
  for (const row of routes) {
    const file = row.id.startsWith('canal.public:') ? row.path : null;
    assert.equal(row.file, file);
    assert.equal(row.render, file ? 'static' : 'runtime');
    assert.equal(row.implicit_head, row.method === 'GET');
    const bytes = file && readFileSync(join(release, 'public', file));
    assert.equal(row.sha256, bytes && createHash('sha256').update(bytes).digest('hex'));
  }
  publicFiles(join(release, 'public'), book);
}

// Edit only declarations and links. Leave each framework's previous build in place.
function edit(work, stage, book, exporting) {
  const pages = join(work, next ? 'app' : 'src/pages');
  const home = join(pages, next ? 'route.js' : 'index.js');
  const snapshot = file => join(pages, file + (next ? '' : '.js'));
  if (stage === 'collision') {
    const path = next ? '../lock.mjs' : '../../lock.mjs';
    writeFileSync(home, "import { latest } from '" + path + "';\nexport const GET = latest;\n");
  }
  if (stage === 'initial') {
    if (exporting) rmSync(join(pages, initial.group), { recursive: true });
    else rmSync(home);
  }
  if (stage === 'moved') {
    renameSync(snapshot(initial.snapshot), snapshot(moved.snapshot));
    if (!exporting) renameSync(join(pages, initial.group), join(pages, moved.group));
  }
  if (stage === 'removed') {
    rmSync(snapshot(moved.snapshot), { recursive: true });
    if (!exporting) rmSync(join(pages, moved.group), { recursive: true });
  }
  const links = { group: exporting ? '' : book.group, snapshot: book.snapshot };
  writeFileSync(join(work, 'links.mjs'), 'export const { group, snapshot } = ' + JSON.stringify(links) + ';\n');
  return links;
}

function inspectBuild(work, stage, book, exporting) {
  const routes = [book.snapshot, ...(book.group ? [book.group + '/[id]', book.group + '/latest'] : [])].filter(Boolean);
  if (next) {
    const app = join(work, '.next/server/app');
    const manifest = read(join(work, '.next/server/app-paths-manifest.json'));
    assert.deepEqual(Object.keys(manifest).filter(path => path.endsWith('/route')).sort(),
      routes.map(url => url + '/route').sort());
    assert.equal(manifest['/page'], 'app/page.js');
    for (const url of routes) assert.equal(manifest[url + '/route'], 'app' + url + '/route.js');
    const prerendered = read(join(work, '.next/prerender-manifest.json')).routes;
    assert.deepEqual(Object.keys(prerendered).filter(url => url.endsWith('.json')), book.snapshot ? [book.snapshot] : []);
    const output = files(app);
    assert.deepEqual(output.filter(path => path.endsWith('.body')), book.snapshot ? [book.snapshot + '.body'] : []);
    assert.deepEqual(output.filter(path => path.endsWith('.json.meta')), book.snapshot ? [book.snapshot + '.meta'] : []);
    if (book.snapshot) {
      const entry = prerendered[book.snapshot];
      const meta = read(join(app, book.snapshot + '.meta'));
      assert.equal(entry.srcRoute, book.snapshot);
      assert.equal(meta.status, 200);
      for (const headers of [meta.headers, entry.initialHeaders]) {
        assert.equal(headers['content-type'], 'application/json');
        assert.equal(headers['cache-control'], 'public, max-age=60');
        assert.equal(headers['x-lock'], 'build');
        assert(!Object.hasOwn(headers, 'set-cookie'));
      }
      assert.equal(readFileSync(join(app, book.snapshot + '.body'), 'utf8'), JSON.stringify(opening));
    }
    const client = join(work, '.next/static');
    checkPublished(client, files(client), book);
    for (const old of [initial, moved]) {
      if (old.group !== book.group) assert(!existsSync(join(app, old.group)), 'stale handler ' + old.group);
      if (old.snapshot !== book.snapshot) assert(!existsSync(join(app, old.snapshot)), 'stale handler ' + old.snapshot);
    }
  } else {
    const manifest = read(join(work, 'routes.json'));
    const expected = [['/', 'page', 'src/pages/index.astro', exporting]];
    for (const path of routes) expected.push([path, 'endpoint', 'src/pages' + path + '.js', path === book.snapshot]);
    if (stage === 'collision') expected.push(['/', 'endpoint', 'src/pages/index.js', false]);
    assert.deepEqual(manifest.map(row => [row.pattern, row.type, row.entrypoint, row.isPrerendered]).sort(), expected.sort());
    publicFiles(join(work, exporting ? 'dist' : 'dist/client'), book, exporting ? ['/index.html'] : []);
  }
  if (!exporting) return;
  const dir = join(work, next ? 'out' : 'dist');
  const published = files(dir);
  assert.deepEqual(published.filter(path => path.endsWith('.json')), book.snapshot ? [book.snapshot] : []);
  if (book.snapshot) {
    assert.equal(readFileSync(join(dir, book.snapshot), 'utf8'), JSON.stringify(opening));
    assert(readFileSync(join(dir, 'index.html'), 'utf8').includes('href="' + book.snapshot + '"'));
  }
  checkPublished(dir, published, book);
}

async function run(browser, work, native, exporting) {
  cpSync(join(root, engine), work, { recursive: true });
  for (const entry of ['lock.mjs', 'public']) cpSync(join(root, entry), join(work, entry), { recursive: true });
  if (!next) {
    cpSync(join(project, 'package.json'), join(work, 'package.json'));
    symlinkSync(join(project, 'node_modules'), join(work, 'node_modules'), 'dir');
  }
  for (const [stage, book] of Object.entries(stages)) {
    if (exporting && stage === 'collision') continue;
    const links = edit(work, stage, book, exporting);
    if (stage === 'initial' && !exporting) {
      const args = next ? [cli, 'dev', '-H', '127.0.0.1', '-p', '0'] : ['dev.mjs'];
      await serve(process.execPath, args, work, origin => inspect(origin, pin, stage, book, true));
      console.log(pin, 'dev · methods, writes and gated stream passed');
    }
    // Require a fresh hook report even if dev already resolved the same declarations.
    if (!next) rmSync(join(work, 'routes.json'), { force: true });
    const result = spawnSync(process.execPath, [cli, 'build'], {
      cwd: work, env: { ...env, CANAL_EXPORT: exporting ? '1' : '0' }, encoding: 'utf8', timeout: 180_000,
    });
    assert.ifError(result.error);
    const log = stripVTControlCharacters(result.stdout + result.stderr);
    const rejected = next && stage === 'collision';
    assert.equal(result.status, rejected ? 1 : 0, log);
    if (rejected) assert.match(log, /Conflicting route and page at \/: route at \/route and page at \/page/);
    else {
      if (stage === 'collision') assert.match(log, /route "\/" is defined in both "src\/pages\/index.js" and "src\/pages\/index.astro"/);
      inspectBuild(work, stage, links, exporting);
      if (!exporting) {
        const args = next ? [cli, 'start', '-H', '127.0.0.1', '-p', '0'] : ['dist/server/entry.mjs'];
        await serve(process.execPath, args, work, async origin => {
          if (stage === 'initial') await keyboard(browser, origin, capture, pin);
          await inspect(origin, pin, stage, book);
        });
        inspectBuild(work, stage, links, false);
      }
    }
    if (!exporting) {
      nativeBuild(native, stage, book);
      await serve(binary, ['serve', stage], native, async origin => {
        if (stage === 'initial') await keyboard(browser, origin, capture, pin + '-redweft');
        await inspect(origin, 'redweft', stage, book);
      });
      publicFiles(join(native, 'release/public'), book);
      renameSync(join(native, 'release'), join(native, stage));
    }
    console.log(pin, exporting ? 'export' : 'production vs Redweft', stage, 'passed');
  }
}

versions();
if (capture) mkdirSync(capture, { recursive: true });
const browser = await require('playwright').chromium.launch({ channel: 'chrome', chromiumSandbox: true });
try {
  console.log(engine, pins[pin], 'Node', process.versions.node, 'Chrome', browser.version());
  for (const exporting of [false, true]) {
    const scratch = mkdtempSync(join(next ? project : tmpdir(), '.canal-'));
    try {
      const native = join(scratch, 'native');
      if (!exporting) {
        for (const dir of ['app', 'public']) cpSync(join(root, dir), join(native, dir), { recursive: true });
      }
      await run(browser, join(scratch, 'reference'), native, exporting);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
} finally {
  await browser.close();
}
