// Use only with the locked tools, synthetic dictionaries and private loopback.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isAbsolute, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, nextServer, serve, staticServer } from '../servers.mjs';
import { navigate } from './browser.mjs';
import { requests } from './requests.mjs';

const [mode, binary] = process.argv.slice(2);
if (process.argv.length !== 4 || !binary || !['export', 'dev', 'production', 'components'].includes(mode)) {
  console.error('usage  node locales/compare.mjs export|dev|production|components PATH_TO_NATIVE_BINARY');
  process.exit(2);
}

const root = import.meta.dirname;
const require = createRequire(import.meta.url);
const exporting = mode === 'export';
const native = resolve(binary);
const capture = process.env.STUDIES_CAPTURE_DIR;
const report = {
  version: 1, mode, router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack',
  cacheComponents: mode === 'components', partialPrefetching: mode === 'components', trailingSlash: true,
};
let stage = 'setup';

function versions() {
  const { engines, dependencies, devDependencies } = require('../package.json');
  const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(process.versions.node, engines.node);
  assert.equal(npm, engines.npm);
  for (const [name, pin] of Object.entries({ ...dependencies, ...devDependencies })) {
    assert.equal(require(name + '/package.json').version, pin, name);
  }
  return { node: process.versions.node, npm, ...dependencies, playwright: devDependencies.playwright };
}

function copyFixture(project) {
  for (const item of ['app', 'dictionaries', 'languages.js', 'next.config.mjs', 'public']) {
    cpSync(join(root, item), join(project, item), { recursive: true });
  }
  if (exporting) rmSync(join(project, 'app/[lang]/ferry'), { recursive: true });
  else cpSync(join(root, 'proxy.js'), join(project, 'proxy.js'));
}

function prepare(project) {
  copyFixture(project);
  if (mode === 'dev') return;
  stage = 'next.build';
  build(project, mode);
  const { config } = JSON.parse(readFileSync(join(project, '.next/required-server-files.json')));
  assert.equal(config.cacheComponents, report.cacheComponents);
  assert.equal(config.partialPrefetching ?? false, report.partialPrefetching);
  assert.equal(config.trailingSlash, report.trailingSlash);
  const { routes } = JSON.parse(readFileSync(join(project, '.next/prerender-manifest.json')));
  report.generated = Object.keys(routes).filter(path => !path.startsWith('/_')).sort();
  assert.deepEqual(report.generated, mode === 'components' ? ['/en', '/en/ferry', '/fr', '/fr/ferry'] : ['/en', '/fr']);
  for (const path of report.generated) {
    assert.equal(routes[path].srcRoute, path.endsWith('/ferry') ? '/[lang]/ferry' : '/[lang]');
    if (path.endsWith('/ferry')) assert.equal(routes[path].renderingMode, 'PARTIALLY_STATIC');
  }
}

function exportsAndErrors(project) {
  stage = 'redweft.export';
  const out = join(project, 'native');
  function invoke(cwd, args, status, diagnostic) {
    const result = spawnSync(native, args, { cwd, encoding: 'utf8', timeout: 10_000 });
    assert.equal(result.status, status, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, diagnostic);
  }
  invoke(root, ['bad'], 2, /^usage /);
  invoke(root, ['export', out], 0, /^$/);
  invoke(root, ['export', out], 1, /^static_output_exists /);
  for (const tree of [out, join(project, 'out')]) {
    for (const lang of ['en', 'fr']) {
      const page = readFileSync(join(tree, lang, 'index.html'), 'utf8');
      assert.ok(page.includes('<html lang="' + lang + '"'));
      assert.doesNotMatch(page, /href="\/(en|fr)\/ferry\//);
      assert.ok(!existsSync(join(tree, lang, 'ferry')));
    }
    assert.ok(!existsSync(join(tree, 'index.html')));
  }
  // A missing required field must fail before the native export starts.
  stage = 'redweft.invalid-dictionary';
  const broken = join(project, 'broken');
  copyFixture(broken);
  const french = join(broken, 'dictionaries/fr.json');
  const translation = JSON.parse(readFileSync(french));
  delete translation.title;
  writeFileSync(french, JSON.stringify(translation));
  invoke(broken, ['export', 'incomplete'], 1, /^invalid_dictionary .*fr\.json/);
  assert.ok(!existsSync(join(broken, 'incomplete')));
  cpSync(join(root, 'dictionaries/fr.json'), french);
  // Remove the fallback. Neither build may publish a page.
  stage = 'redweft.missing-translation';
  const file = join(broken, 'dictionaries/en.json');
  const dictionary = JSON.parse(readFileSync(file));
  delete dictionary.caption;
  writeFileSync(file, JSON.stringify(dictionary));
  invoke(broken, ['export', 'incomplete'], 1, /^missing_translation .*caption/);
  assert.ok(!existsSync(join(broken, 'incomplete')));
  report.nativeFailures = ['usage', 'static_output_exists', 'invalid_dictionary', 'missing_translation'];
  stage = 'next.missing-translation';
  const bad = spawnSync(process.execPath, [require.resolve('next/dist/bin/next'), 'build'], {
    cwd: broken, timeout: 180_000, encoding: 'utf8', env: { ...process.env, STUDIES_EXPORT: '1' },
  });
  assert.equal(bad.status, 1);
  assert.match(bad.stdout + bad.stderr, /missing_translation: caption/);
  assert.ok(!existsSync(join(broken, 'out/fr/index.html')));
  report.nextFailures = ['missing_translation'];
}

process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';
process.env.JOURNAL_CACHE = mode === 'components' ? '1' : '0';
const project = mkdtempSync(join(root, '../.run-locales-'));
try {
  report.tools = versions();
  if (capture) {
    assert.ok(isAbsolute(capture), 'Use a new absolute directory for captures');
    mkdirSync(capture, { mode: 0o700 });
  }
  prepare(project);
  if (exporting) exportsAndErrors(project);
  stage = 'chrome.launch';
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  report.tools.chrome = browser.version();
  try {
    for (const name of ['redweft', 'next']) {
      stage = name + '.listen';
      const inspect = async origin => {
        const checks = await requests(name, origin, mode, label => { stage = label; });
        stage = name + '.navigation';
        const views = await navigate({ name, mode, browser, origin, capture });
        report[name] = { requests: checks, views };
      };
      if (exporting) await staticServer(join(project, name === 'next' ? 'out' : 'native'), inspect);
      else if (name === 'next') await nextServer(project, mode, '', inspect);
      else await serve(native, ['serve'], root, inspect);
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error('FAIL locales/' + mode + '/' + stage, error);
  process.exitCode = 1;
} finally {
  rmSync(project, { recursive: true, force: true });
}
