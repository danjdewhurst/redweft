import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join, resolve } from 'node:path';
import { inspect } from './inspect.mjs';

const root = import.meta.dirname;
const pins = {
  baseline: ['astro/baseline', 'astro', '7.3.3'],
  upgrade: ['astro/upgrade', 'astro', '7.5.5'],
  next: [process.env.NEXT_REFERENCE ?? 'next', 'next', '16.5.3'],
  native: ['astro/baseline', 'redweft'],
};
const target = process.argv[2] ?? 'all';
assert(target === 'all' || Object.hasOwn(pins, target));
assert.equal(process.versions.node, '26.15.1');
assert.equal(execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(), '11.21.3');
const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2' };

function builder(project, work, name) {
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: work, env, encoding: 'utf8' });
  if (name === 'redweft') {
    const binary = process.env.PAGE_ASSETS_BINARY ?? join(root, '../../build/page-assets');
    return expectedError => {
      const { status, stdout, stderr } = spawnSync(resolve(binary), [], { cwd: work, env, encoding: 'utf8' });
      assert.equal(stdout, '');
      assert.equal(status, expectedError ? 1 : 0, stderr);
      if (expectedError) return assert.match(stderr, expectedError);
      assert.equal(stderr, '');
      assert.deepEqual(readdirSync(join(work, 'native')), ['atlas']);
      return join(work, 'native/atlas');
    };
  }
  cpSync(join(root, name), work, { recursive: true });
  const astro = name === 'astro';
  if (astro) cpSync(join(project, 'package.json'), join(work, 'package.json'));
  const bin = astro ? 'astro/bin/astro.mjs' : 'next/dist/bin/next';
  return () => {
    run(process.execPath, [join(project, 'node_modules', bin), 'build']);
    return join(work, astro ? 'dist' : 'out');
  };
}

function retired(paths, next, marker) {
  for (const path of paths) assert(!next.files.has(path), 'stale file ' + path);
  for (const file of next.files.values()) {
    const bytes = readFileSync(file);
    if (marker) assert(!bytes.includes(marker), 'stale content in ' + file);
    for (const path of paths) assert(!bytes.includes(basename(path)), 'stale reference in ' + file);
  }
}

async function compare(pin) {
  const [folder, name, version] = pins[pin];
  const project = resolve(root, '..', folder);
  const require = createRequire(join(project, 'package.json'));
  const installed = name => require('./node_modules/' + name + '/package.json').version;
  const native = name === 'redweft';
  if (!native) assert.equal(installed(name), version);
  assert.equal(installed('playwright'), '1.66.1');
  if (name === 'next') {
    assert.equal(installed('react'), '19.3.1');
    assert.equal(installed('react-dom'), '19.3.1');
  }
  const browser = await require('playwright').chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  const work = mkdtempSync(join(project, '.run-'));
  try {
    console.log(name, version ?? 'checkout', 'Chrome', browser.version());
    const inputs = join(work, 'assets');
    cpSync(join(root, 'assets'), inputs, { recursive: true });
    const build = builder(project, work, name);
    const check = (step, edition = 'summer-plate', capture) => inspect(browser, build(), {
      step, edition, name, inputs, capture,
    });
    const capture = process.env.CAPTURE_DIR;
    const before = await check('clean', 'spring-plate', capture && (native ? capture : join(capture, pin)));

    // StaticSite writes fresh trees. Keep each prior export through the edits.
    if (native) {
      const prior = Array.from(before.files.values(), path => [path, readFileSync(path)]);
      build(/^static_output_exists  /);
      for (const [path, contents] of prior) assert.deepEqual(readFileSync(path), contents);
      renameSync(join(work, 'native'), join(work, 'spring'));
      const shared = join(inputs, 'lib/shared.js');
      const original = readFileSync(shared, 'utf8');
      writeFileSync(shared, original.replace('./edition.js', './missing.js'));
      build(/^asset_missing  .*lib\/missing\.js.*lib\/shared\.js/);
      assert(!existsSync(join(work, 'native')));
      writeFileSync(shared, original);
    }
    const leaf = join(inputs, 'lib/edition.js');
    writeFileSync(leaf, readFileSync(leaf, 'utf8').replace('spring-plate', 'summer-plate'));
    const summer = await check('module edit');
    retired(before.scripts, summer, 'spring-plate');
    assert.deepEqual(before.styles, summer.styles);
    assert.deepEqual(before.images, summer.images);

    if (native) renameSync(join(work, 'native'), join(work, 'summer'));
    const water = join(inputs, 'water.svg');
    writeFileSync(water, readFileSync(water, 'utf8').replace('#619783', '#407b68'));
    const repaint = await check('background edit');
    retired([summer.background, summer.images.water], repaint, '#619783');
    assert.equal(summer.images.leaf, repaint.images.leaf);
    assert.deepEqual(summer.scripts, repaint.scripts);

    if (native) renameSync(join(work, 'native'), join(work, 'repaint'));
    const icon = join(inputs, 'leaf.svg');
    writeFileSync(icon, readFileSync(icon, 'utf8').replace('#236254', '#263a79'));
    const recolor = await check('image import edit');
    retired([repaint.images.leaf, repaint.imageModule], recolor, '#236254');
    const others = result => result.scripts.filter(path => path !== result.imageModule);
    assert.deepEqual(others(repaint), others(recolor));
    assert.deepEqual(repaint.styles, recolor.styles);
    assert.equal(repaint.images.water, recolor.images.water);
  } finally {
    await browser.close();
    rmSync(work, { recursive: true, force: true });
  }
}

for (const pin of target === 'all' ? Object.keys(pins) : [target]) await compare(pin);
