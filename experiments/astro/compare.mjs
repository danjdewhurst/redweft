import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inspect, exercise } from './inspect.mjs';

const here = import.meta.dirname;
const root = resolve(here, '../..');
const versions = { baseline: '7.3.3', upgrade: '7.5.5' };
const [target = 'all', fault] = process.argv.slice(2);
if (!['all', ...Object.keys(versions)].includes(target) ||
    ![undefined, '--stale', '--draft', '--spacing', '--feed-spacing'].includes(fault) || process.argv.length > 4) {
  console.error('Use compare.mjs [baseline|upgrade|all] [--stale|--draft|--spacing|--feed-spacing]');
  process.exit(2);
}
assert.equal(process.versions.node, '26.15.1');
const scratch = mkdtempSync(join(tmpdir(), 'journal-'));
const env = { ...process.env, BLOOD_OFFLINE: '1', ASTRO_TELEMETRY_DISABLED: '1', TZ: 'UTC' };
const run = (program, args, cwd) => execFileSync(program, args, { cwd, env, encoding: 'utf8' });

function buildNative() {
  // A prebuilt binary can be brought into an isolated, offline test environment.
  if (process.env.JOURNAL_BINARY) return resolve(process.env.JOURNAL_BINARY);
  const version = run('blood', ['--version'], root).trim();
  assert.match(version, /^blood 0\.0\.25\b/);
  console.log(version, run('git', ['rev-parse', 'HEAD'], root).trim());
  const binary = join(scratch, 'journal');
  run('blood', ['build', 'integration.journal.main', '--dev', '--frozen', '-o', binary], root);
  return binary;
}

async function compare(pin, binary) {
  const source = join(here, pin);
  const require = createRequire(join(source, 'package.json'));
  const lock = require('./package-lock.json');
  for (const dependency of Object.keys(lock.packages[''].dependencies)) {
    const installed = require(`./node_modules/${dependency}/package.json`).version;
    assert.equal(installed, lock.packages[''].dependencies[dependency], `Run npm ci in ${pin}`);
  }
  const version = require('./node_modules/astro/package.json').version;
  assert.equal(version, versions[pin]);
  const work = join(scratch, pin);
  cpSync(join(here, 'journal'), work, { recursive: true });
  cpSync(join(source, 'package.json'), join(work, 'package.json'));
  symlinkSync(join(source, 'node_modules'), join(work, 'node_modules'), 'dir');
  const browser = await require('playwright').chromium.launch({
    channel: 'chrome', chromiumSandbox: true, headless: true,
  });
  try {
    console.log(`${pin} · Astro ${version} · Node ${process.versions.node} · Chrome ${browser.version()}`);
    const nested = join(work, 'posts/marsh');
    const ferry = join(work, 'posts/ferry.md');
    const native = join(work, 'native');
    const reference = join(work, 'dist');
    for (const phase of ['initial', 'rename', 'draft', 'delete']) {
      if (phase === 'rename') renameSync(join(nested, 'rushes.md'), join(nested, 'bend.md'));
      if (phase === 'draft') {
        const text = readFileSync(ferry, 'utf8');
        assert.match(text, /draft: false/);
        writeFileSync(ferry, text.replace('draft: false', 'draft: true'));
      }
      if (phase === 'delete') rmSync(join(work, 'posts/wood.md'));

      // Reuse the Astro project across edits. StaticSite requires a fresh destination.
      run(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build', '--silent'], work);
      run(binary, [], work);
      if (fault === '--stale' && phase === 'rename') {
        const xml = join(native, 'sitemap-0.xml');
        writeFileSync(xml, readFileSync(xml, 'utf8').replace('/marsh/bend/', '/marsh/rushes/'));
      }
      if (fault === '--draft' && phase === 'draft') {
        const file = join(native, 'search.json');
        const index = JSON.parse(readFileSync(file));
        index.pages.push({ path: '/posts/ferry/', title: 'The old ferry', sections: [] });
        writeFileSync(file, JSON.stringify(index));
      }
      if (phase === 'initial' && ['--spacing', '--feed-spacing'].includes(fault)) {
        const file = join(native, fault === '--spacing' ? 'posts/marsh/rushes/index.html' : 'feed.xml');
        const text = readFileSync(file, 'utf8');
        const damaged = text.replace('a <strong>', 'a<strong>').replace('a &lt;strong&gt;', 'a&lt;strong&gt;');
        assert.notEqual(damaged, text, 'Spacing fault did not change the article');
        writeFileSync(file, damaged);
      }
      const expected = await inspect(browser, reference, phase, 'Astro');
      const actual = await inspect(browser, native, phase, 'Redweft');
      assert.deepEqual(actual, expected, `${pin}/${phase} · semantic output`);
      if (phase === 'initial') {
        await exercise(browser, reference);
        await exercise(browser, native, pin === 'baseline' ? process.env.CAPTURE_DIR : undefined);
      }
      console.log(`  ${phase} · ${actual.pages.length} pages · ${actual.feed.length} posts · matched`);
      renameSync(native, join(work, `native-${phase}`));
    }
  } finally {
    await browser.close();
  }
}

try {
  const binary = buildNative();
  for (const pin of target === 'all' ? Object.keys(versions) : [target]) await compare(pin, binary);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
