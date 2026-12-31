import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { serve, visit } from './visit.mjs';

const root = import.meta.dirname;
const pins = { native: 'checkout', next: '16.5.3', baseline: '7.3.3', upgrade: '7.5.5' };
const target = process.argv[2] ?? 'all';
if (process.argv.length > 3 || !(target === 'all' || Object.hasOwn(pins, target))) {
  console.error('usage  node experiments/fonts/check.mjs [native|next|baseline|upgrade|all]');
  process.exit(2);
}
assert.equal(process.versions.node, '26.15.1');
assert.equal(execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(), '11.21.3');
const licence = join(root, '../../site/public/inter-license.txt');
const inputs = ['latin', 'latin-ext', 'dial', 'dial-italic'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

// Turbopack reads a mocked Google CSS response but fetches the WOFF2 URLs.
// Serve exactly the two fixture files on a private, ephemeral loopback port.
async function withProvider(work, run) {
  const data = JSON.parse(readFileSync(join(work, 'assets/inter.json')));
  assert.equal(data.family, 'Inter');
  assert.deepEqual([data.min, data.max], [100, 900]);
  const files = new Map(data.subsets.map(({ name }) => ['/' + name + '.woff2', join(work, 'assets', name + '.woff2')]));
  assert.deepEqual([...files.keys()], ['/latin.woff2', '/latin-ext.woff2']);
  const requests = new Set();
  await serve((req, res) => {
    const file = files.get(req.url);
    requests.add(req.url);
    if (!file || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'font/woff2' }).end(readFileSync(file));
  }, async origin => {
    const css = data.subsets.map(({ name, first, last }) => `/* ${name} */
@font-face {
  font-family: '${data.family}';
  font-weight: ${data.min} ${data.max};
  font-style: normal;
  font-display: swap;
  src: url(${origin}/${name}.woff2) format('woff2');
  unicode-range: U+${first.toString(16)}-${last.toString(16)};
}`).join('\n');
    const key = 'https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap';
    const mock = join(work, 'provider.cjs');
    writeFileSync(mock, 'module.exports = ' + JSON.stringify({ [key]: css }));
    await run({ NEXT_FONT_GOOGLE_MOCKED_RESPONSES: mock });
    assert.deepEqual(requests, new Set(files.keys()));
  });
}

function inventory(out, assets, pin) {
  const files = new Map();
  for (const entry of readdirSync(out, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    assert(entry.isFile(), entry.name);
    const path = join(entry.parentPath, entry.name);
    const bytes = readFileSync(path);
    const url = '/' + relative(out, path);
    files.set(url, bytes);
    if (/\.(html|css)$/.test(url)) {
      assert(!/fonts\.(googleapis|gstatic)\.com|127\.0\.0\.1:|\/assets\/inter\.json/.test(bytes.toString()),
        'build-only font source in ' + url);
    }
    if (pin === 'native' && entry.parentPath === join(out, 'assets')) {
      assert(entry.name.includes('.' + hash(bytes) + '.'), 'incorrect fingerprint ' + entry.name);
    }
  }
  assert.deepEqual(files.get('/inter-license.txt'), readFileSync(licence));
  if (pin === 'native') assert.equal(files.size, 10, 'two pages, four fonts, three styles and one licence');
  const fonts = [...files.keys()].filter(path => path.endsWith('.woff2'));
  assert.equal(fonts.length, inputs.length);
  const urls = {};
  for (const name of inputs) {
    const data = readFileSync(join(assets, name + '.woff2'));
    const path = fonts.find(file => files.get(file).equals(data));
    assert(path && !path.endsWith('/' + name + '.woff2'), 'missing or unhashed font ' + name);
    urls[name] = path;
  }
  assert.equal(new Set(Object.values(urls)).size, inputs.length);
  return { files, urls };
}

async function exercise(work, project, pin, browser, environment) {
  const native = pin === 'native';
  const next = pin === 'next';
  const assets = join(work, 'assets');
  const out = join(work, native ? 'native' : next ? 'out' : 'dist');
  const env = {
    ...environment, PATH: native ? '' : process.env.PATH, LANG: 'C.UTF-8', TZ: 'UTC',
    CI: '1', BLOOD_OFFLINE: '1', ASTRO_TELEMETRY_DISABLED: '1', NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2',
  };
  const options = { cwd: work, env, encoding: 'utf8', timeout: 90000 };
  const binary = resolve(process.env.FONT_BINARY ?? join(root, '../../build/tide'));
  const cli = join(project, 'node_modules', next ? 'next/dist/bin/next' : 'astro/bin/astro.mjs');
  async function build(failure) {
    if (native) {
      const { status, stdout, stderr, error } = spawnSync(binary, [], options);
      assert.ifError(error);
      assert.equal(stdout, '');
      assert.equal(status, failure ? 1 : 0, stderr);
      if (failure) return assert.match(stderr, failure);
      assert.equal(stderr, '');
    } else {
      const run = promisify(execFile)(process.execPath, [cli, 'build'], options);
      if (failure) {
        return assert.rejects(run, error => {
          assert.equal(error.code, 1, error.message);
          assert.match(error.stdout + error.stderr, failure);
          return true;
        });
      }
      await run;
    }
    return inventory(out, assets, pin);
  }

  const shows = JSON.parse(readFileSync(join(assets, 'shows.json')));
  const clean = await build();
  const checks = await visit(browser, pin, clean, shows);
  if (native) {
    await build(/^static_output_exists  /);
    assert.deepEqual(inventory(out, assets, pin), clean);
    renameSync(out, join(work, 'first'));
  }
  assert.deepEqual((await build()).urls, clean.urls);
  if (native) renameSync(out, join(work, 'repeat'));

  // Change only the WOFF2 revision fields, keeping both fonts valid. Neither
  // source path nor provider URL changes. The other two files must stay put.
  for (const name of ['latin', 'dial']) {
    const path = join(assets, name + '.woff2');
    const bytes = readFileSync(path);
    bytes[27] ^= 1;
    writeFileSync(path, bytes);
  }
  const edited = await build();
  for (const name of inputs) {
    const old = clean.urls[name];
    if (name === 'latin' || name === 'dial') {
      assert.notEqual(edited.urls[name], old);
      assert(!edited.files.has(old));
      for (const bytes of edited.files.values()) assert(!bytes.includes(basename(old)), 'stale reference ' + old);
    } else assert.equal(edited.urls[name], old);
  }
  await visit(browser, pin, edited, shows, true);
  if (native) renameSync(out, join(work, 'edited'));

  if (native) {
    const path = join(assets, 'inter.json');
    const original = readFileSync(path);
    const invalid = JSON.parse(original);
    invalid.subsets[0].name = '../undeclared';
    writeFileSync(path, JSON.stringify(invalid));
    await build(/^font_provider  Supply the Inter fixture .*assets\/inter\.json\.\n$/);
    assert(!existsSync(out));
    writeFileSync(path, original);
  }

  for (const name of ['dial', 'latin']) {
    const path = join(assets, name + '.woff2');
    renameSync(path, path + '.removed');
    await build(native ? new RegExp('^asset_io  .*assets/' + name + '\\.woff2') :
      next && name === 'dial' ? /TurbopackInternalError: Missing content when trying to generate the content hash/ :
      next ? /status 404 when requesting http:\/\/127\.0\.0\.1:\d+\/latin\.woff2/ :
      new RegExp('ENOENT: .*assets/' + name + '\\.woff2'));
    if (native) assert(!existsSync(out));
    renameSync(path + '.removed', path);
    // Only publish on a zero exit. Next leaves the prior export in place.
    if (next) assert.deepEqual(inventory(out, assets, pin), edited);
    else assert(!existsSync(join(out, 'index.html')));
  }
  assert.deepEqual((await build()).urls, edited.urls);
  return { urls: clean.urls, edited: edited.urls, checks };
}

async function compare(pin) {
  const astro = pin === 'baseline' || pin === 'upgrade';
  const project = join(root, '..', astro ? 'astro/' + pin : 'next');
  const require = createRequire(join(project, 'package.json'));
  const version = name => require('./node_modules/' + name + '/package.json').version;
  assert.equal(version('playwright'), '1.66.1');
  if (astro) assert.equal(version('astro'), pins[pin]);
  if (pin === 'next') {
    assert.equal(version('next'), pins.next);
    for (const dependency of ['react', 'react-dom']) assert.equal(version(dependency), '19.3.1');
  }
  const browser = await require('playwright').chromium.launch({
    channel: 'chrome', headless: true, chromiumSandbox: true,
  });
  const work = mkdtempSync(join(pin === 'next' ? project : tmpdir(), '.fonts-'));
  // Turbopack ignores ancestor lockfiles that would include HOME.
  const home = mkdtempSync(join(tmpdir(), 'tide-home-'));
  try {
    // Copy only fixture inputs. Leave any local environment files behind.
    for (const name of ['shows.json', 'inter.json', 'station.css', ...inputs.map(n => n + '.woff2')]) {
      cpSync(join(root, 'assets', name), join(work, 'assets', name));
    }
    if (pin === 'native') copyFileSync(licence, join(work, 'inter-license.txt'));
    else {
      const engine = astro ? 'astro' : 'next';
      const templates = astro ? ['src/Layout.astro', 'src/pages/index.astro', 'src/pages/notes.astro'] :
        ['app/layout.jsx', 'app/page.jsx', 'app/notes/page.jsx'];
      for (const name of [engine + '.config.mjs', ...templates]) cpSync(join(root, engine, name), join(work, name));
      mkdirSync(join(work, 'public'));
      copyFileSync(licence, join(work, 'public/inter-license.txt'));
    }
    if (astro) {
      copyFileSync(join(project, 'package.json'), join(work, 'package.json'));
      mkdirSync(join(work, 'node_modules'));
      symlinkSync(join(project, 'node_modules/astro'), join(work, 'node_modules/astro'), 'dir');
    }
    const report = { pin, version: pins[pin], chrome: browser.version() };
    const run = async provider => Object.assign(report, await exercise(work, project, pin, browser, { HOME: home, ...provider }));
    if (pin === 'next') await withProvider(work, run);
    else await run({});
    return report;
  } finally {
    await browser.close();
    rmSync(home, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

const reports = [];
for (const pin of target === 'all' ? Object.keys(pins) : [target]) reports.push(await compare(pin));
console.log(JSON.stringify({ version: 1, reports }));
