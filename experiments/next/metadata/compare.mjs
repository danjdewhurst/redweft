// Run in a disposable offline checkout. All servers use IPv4 loopback.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, nextServer, serve, staticServer } from '../servers.mjs';
import { check } from './checks.mjs';

const [mode, binary, flag] = process.argv.slice(2);
const cacheComponents = flag === '--cache-components' && mode !== 'export';
if (!['dev', 'production', 'export'].includes(mode) || !binary || binary.startsWith('--') ||
    process.argv.length !== (cacheComponents ? 5 : 4)) {
  console.error('usage  node metadata/compare.mjs dev|production|export PATH_TO_NATIVE_BINARY [--cache-components]');
  console.error('Use --cache-components only in dev or production.');
  process.exit(2);
}
process.env.STUDIES_METADATA_CACHE = cacheComponents ? '1' : '0';
const { default: config } = await import('./next.config.mjs');
const source = import.meta.dirname;
const program = resolve(binary);
const report = { version: 1, mode, router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack',
  cacheComponents: config.cacheComponents, partialPrefetching: config.partialPrefetching,
  trailingSlash: config.trailingSlash, skipTrailingSlashRedirect: config.skipTrailingSlashRedirect };
let active = 'setup';

function versions() {
  const require = createRequire(import.meta.url);
  const { engines, dependencies, devDependencies } = require('../package.json');
  const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(process.versions.node, engines.node);
  assert.equal(npm, engines.npm);
  for (const [name, pin] of Object.entries({ ...dependencies, ...devDependencies })) {
    assert.equal(require(name + '/package.json').version, pin, name);
  }
  return { node: process.versions.node, npm, ...dependencies, playwright: devDependencies.playwright,
    nativeSHA256: createHash('sha256').update(readFileSync(program)).digest('hex') };
}

function invoke(project, args, status, message) {
  const run = spawnSync(program, args, { cwd: project, encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, status, run.stderr || run.error?.message);
  assert.equal(run.stdout, '');
  assert.match(run.stderr, message);
}

async function nativeInputs(browser, project, prints) {
  const data = join(project, 'app/prints.json');
  invoke(project, ['serve', 'extra'], 2, /^usage /);
  for (const invalid of [[], [prints[0], prints[0]], [{ ...prints[0], slug: '../retired' }, prints[1]],
    [{ ...prints[0], ink: '"><g/>' }, prints[1]]]) {
    writeFileSync(data, JSON.stringify(invalid));
    invoke(project, ['export', 'bad-output'], 1, /^print_data /);
    assert.ok(!existsSync(join(project, 'bad-output')));
  }
  // Check real HTML parsing, including the title's special parsing rules.
  if (mode === 'export') {
    const text = '</title><meta name="rogue" content="yes"><script>window.rogue=1</script>&"';
    writeFileSync(data, JSON.stringify([{ ...prints[0], title: text, description: text, alt: text }, prints[1]]));
    invoke(project, ['export', 'escaped'], 0, /^$/);
    await staticServer(join(project, 'escaped'), async origin => {
      const page = await browser.newPage({ baseURL: origin });
      try {
        await page.goto('/prints/amber/');
        assert.equal(await page.title(), text + ' · Sun studies');
        assert.equal(await page.locator('meta[name=rogue]').count(), 0);
        assert.equal(await page.evaluate(() => window.rogue), undefined);
        for (const selector of ['meta[name=description]', 'meta[property="og:title"]', 'meta[property="og:image:alt"]']) {
          assert.equal(await page.locator(selector).getAttribute('content'), text);
        }
      } finally { await page.close(); }
    }, mediaType);
  }
  writeFileSync(data, JSON.stringify(prints));
}

// The same file-only host serves both exports. No fallback for missing files.
function mediaType(path) {
  if (path.endsWith('/opengraph-image') || path.endsWith('.png')) return 'image/png';
  if (path.endsWith('.svg')) return 'image/svg+xml';
  if (path.endsWith('.xml')) return 'application/xml';
}

async function edition(browser, label, previous) {
  active = label + '/prepare';
  const project = mkdtempSync(join(source, '../.run-metadata-'));
  try {
    for (const file of ['app', 'art', 'next.config.mjs']) {
      cpSync(join(source, file), join(project, file), { recursive: true });
    }
    const data = join(project, 'app/prints.json');
    const prints = JSON.parse(readFileSync(data, 'utf8'));
    if (previous) {
      Object.assign(prints[0], { slug: 'copper', title: 'Copper & tide', ink: 'b83e28',
        description: 'A new impression of “High tide” in copper & gold.', alt: 'Orange sun above the inlet at high tide' });
      writeFileSync(data, JSON.stringify(prints));
    } else {
      active = label + '/redweft/invalid inputs and HTML escaping';
      await nativeInputs(browser, project, prints);
    }
    if (mode === 'export' || cacheComponents) {
      const route = join(project, 'app/prints/[slug]');
      cpSync(join(source, 'export/layout.jsx'), join(route, 'layout.jsx'));
      cpSync(join(source, cacheComponents ? 'cache' : 'export', 'opengraph-image.jsx'), join(route, 'opengraph-image.jsx'));
      // The page waits for its slug before it can decide whether to call notFound().
      if (cacheComponents) appendFileSync(join(route, 'page.jsx'), '\nexport const instant = false;\n');
    }
    // Static export requires this declaration. Cache Components forbids it.
    if (mode === 'export') {
      for (const name of ['robots.js', 'sitemap.js']) {
        appendFileSync(join(project, 'app', name), "\nexport const dynamic = 'force-static';\n");
      }
    }
    const results = {};
    for (const name of ['redweft', 'next']) {
      const native = name === 'redweft';
      const stage = scenario => { active = [label, name, scenario].join('/'); };
      const old = previous?.[name].pages['/prints/amber/'].fields;
      const inspect = origin => check({ browser, origin, mode, prints, native, stage, cacheComponents,
        previous: old && { path: new URL(old.canonical).pathname, image: old['og:image'] } });
      stage('build');
      if (!native && mode !== 'dev') build(project, mode);
      if (mode === 'export') {
        if (native) invoke(project, ['export', 'native'], 0, /^$/);
        results[name] = await staticServer(join(project, native ? 'native' : 'out'), inspect, mediaType);
      } else {
        stage('listen');
        results[name] = await (native ? serve(program, ['serve'], project, inspect) :
          nextServer(project, mode, '', inspect));
      }
      if (previous) {
        stage('unchanged sibling metadata');
        assert.deepEqual(results[name].pages['/prints/blue/'].fields, previous[name].pages['/prints/blue/'].fields);
      }
    }
    assert.deepEqual(results.redweft.sitemap, results.next.sitemap);
    return results;
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}

process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';
try {
  report.tools = versions();
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try {
    report.tools.chrome = browser.version();
    report.original = await edition(browser, 'original');
    report.renamed = await edition(browser, 'renamed', report.original);
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error('FAIL ' + mode + '/' + active, error);
  process.exitCode = 1;
}
