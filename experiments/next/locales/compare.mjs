// Use only with the locked tools, synthetic dictionaries and private loopback.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isAbsolute, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, nextServer, serve, staticServer } from '../servers.mjs';
import { navigate } from './browser.mjs';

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

async function requests(name, origin) {
  const blood = name === 'redweft';
  const results = {};
  async function read(label, path, status, headers = {}, method = 'GET') {
    stage = name + '.' + label;
    const reply = await fetch(origin + path, { method, headers, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    const body = await reply.text();
    assert.equal(reply.status, status, path);
    const location = reply.headers.get('location');
    const cache = reply.headers.get('cache-control');
    if (status !== 307 && status !== 308) assert.equal(location, null);
    if (status === 307 || status === 406) {
      assert.match(cache, /no-store/);
      assert.equal(reply.headers.get('vary'), 'Accept-Language, Cookie');
    }
    if (method === 'HEAD') assert.equal(body, '');
    if (status === 200 && path.endsWith('.css')) assert.match(reply.headers.get('content-type'), /^text\/css/);
    results[label] = { status, location, cache };
    return { body, location, cache, hit: reply.headers.get('x-nextjs-cache') };
  }

  for (const path of ['/de/', '/de/ferry/', '/FR/', '/fr-CA/', '/france/', '/fr/en/', '/fr/removed/']) {
    await read('missing-' + path, path, 404, { 'Accept-Language': 'fr' });
  }
  await read('stylesheet', '/journal.css', 200, { 'Accept-Language': 'fr' });
  if (exporting) {
    for (const path of ['/', '/fr', '/ferry/', '/en/ferry/', '/fr/ferry/']) await read('absent-' + path, path, 404);
  } else {
    // Check both hops manually. A client following redirects could hide a loop
    // or a second decision that silently changed the requested language.
    const query = '?trip=late&tag=a+b&tag=c%2Bd&empty=&from=%2Fguide%3Fx%3D1';
    for (const [label, accept, choice, expected] of [
      ['default', '', '', 'en'],
      ['quality', 'en;q=0.5, FR;q=0.9', '', 'fr'],
      ['explicit', 'en', 'FR', 'fr'],
      ['unknown-cookie', 'fr', 'de', 'fr'],
      ['unknown-header', 'de', '', 'en'],
      ['zero', 'en;q=0, *;q=0.2', '', 'fr'],
      ['region', 'fr-CA', '', blood ? 'fr' : 'en'],
      ['tie', 'fr, en', '', blood ? 'fr' : 'en'],
      ['malformed', 'fr;q=2, en;q=0.7', '', blood ? 'en' : 'fr'],
      ['refused', '*;q=0', '', blood ? null : 'en'],
    ]) {
      const page = label === 'explicit' ? '/ferry/' : '/';
      const headers = { 'Accept-Language': accept };
      if (choice) headers.Cookie = 'NEXT_LOCALE=' + choice;
      const { location } = await read(label, page + query, expected ? 307 : 406, headers);
      if (!expected) continue;
      assert.equal(location, '/' + expected + page + query);
      const { body } = await read(label + '-target', location, 200, headers);
      assert.ok(body.includes('<html lang="' + expected + '"'));
      if (page === '/ferry/') assert.ok(body.includes('Traversée du soir · 18:30'));
    }
    assert.equal((await read('head', '/', 307, { 'Accept-Language': 'fr' }, 'HEAD')).location, '/fr/');
    const slash = (await read('slash', '/fr' + query, 308)).location;
    assert.equal(slash, '/fr/' + (blood ? query : query.replace('a+b', 'a%20b')));
    assert.deepEqual([...new URL(slash, origin).searchParams], [...new URLSearchParams(query)]);
    await read('slash-target', slash, 200);
  }

  // Alternate requests to the same two static keys with hostile hints. Vary
  // the timetable on each pass so that a stored request result would fail.
  for (const [i, lang] of ['en', 'fr', 'en', 'fr'].entries()) {
    const other = lang === 'en' ? 'fr' : 'en';
    const headers = { 'Accept-Language': other, Cookie: 'NEXT_LOCALE=' + other };
    const path = '/' + lang + '/';
    const guide = await read('guide-' + i, path, 200, headers);
    const title = lang === 'fr' ? 'Le phare du Nord' : 'The North Light';
    assert.ok(guide.body.includes('<h1>' + title + '</h1>'));
    assert.ok(guide.body.includes('<figcaption lang="en">North Sound, looking west</figcaption>'));
    if (exporting) continue;
    if (!blood && mode !== 'dev') {
      assert.equal(guide.hit, 'HIT');
      assert.equal(guide.cache, 's-maxage=31536000');
    } else assert.match(guide.cache, /no-store/);
    const late = i >= 2;
    const timetable = await read('ferry-' + i, path + 'ferry/' + (late ? '?trip=late' : ''), 200, headers);
    assert.match(timetable.cache, /no-store/);
    const time = lang === 'fr' ? (late ? 'Traversée du soir · 18:30' : 'Traversée du matin · 08:15')
      : (late ? 'Evening sailing · 18:30' : 'Morning sailing · 08:15');
    assert.ok(timetable.body.includes('<p class="section">' + time + '</p>'));
  }
  return results;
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
        const checks = await requests(name, origin);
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
