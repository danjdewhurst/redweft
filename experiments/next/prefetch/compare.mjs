import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, nextServer, serve } from '../servers.mjs';
import { journeys } from '../../prefetch/trace.mjs';

const [name, binary] = process.argv.slice(2);
const native = name === 'redweft';
if (native ? process.argv.length !== 4 : !['default', 'components', 'blocked'].includes(name) || process.argv.length !== 3) {
  console.error('usage  node prefetch/compare.mjs default|components|blocked | redweft PATH_TO_FERRY');
  process.exit(2);
}
const require = createRequire(import.meta.url);
const { engines, dependencies, devDependencies } = require('../package.json');
assert.equal(process.versions.node, engines.node);
const tools = { node: process.versions.node, playwright: require('playwright/package.json').version };
assert.equal(tools.playwright, devDependencies.playwright);
const report = { version: 1, name, mode: 'production', tools };
const root = import.meta.dirname;
async function check(origin) {
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  try {
    tools.chrome = browser.version();
    Object.assign(report, await journeys(browser, origin, name));
  } finally { await browser.close(); }
}
if (native) {
  await serve(resolve(binary), [], resolve(root, '../../prefetch'), check);
} else {
  for (const [pkg, pin] of Object.entries(dependencies)) {
    tools[pkg] = require(pkg + '/package.json').version;
    assert.equal(tools[pkg], pin);
  }
  process.env.NEXT_TELEMETRY_DISABLED = '1';
  process.env.RAYON_NUM_THREADS = '2';
  const cacheComponents = name !== 'default';
  const settings = { cacheComponents, ...(cacheComponents ? { partialPrefetching: true } : {}),
    trailingSlash: true, devIndicators: false, experimental: { cpus: 2 } };
  report.reference = { router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack', settings };
  const project = mkdtempSync(join(root, '../.ferry-'));
  try {
    cpSync(join(root, 'app'), join(project, 'app'), { recursive: true });
    if (name === 'components') {
      // Keep Sea Lock dynamic without adding a loading boundary.
      appendFileSync(join(project, 'app/lock/page.jsx'), '\nexport const instant = false;\n');
    }
    mkdirSync(join(project, 'public'));
    cpSync(join(root, '../../prefetch/departures.css'), join(project, 'public/departures.css'));
    writeFileSync(join(project, 'next.config.mjs'), 'export default ' + JSON.stringify(settings));
    if (name === 'blocked') {
      const result = spawnSync(process.execPath, [require.resolve('next/dist/bin/next'), 'build'], {
        cwd: project, encoding: 'utf8', timeout: 180_000,
      });
      assert.equal(result.status, 1, result.error?.message ?? result.stderr);
      const log = result.stdout + result.stderr;
      assert.match(log, /Route "\/lock": Next.js encountered uncached or runtime data/);
      assert.match(log, /outside of `<Suspense>`/);
      report.blocked = { route: '/lock', status: result.status, missing: 'Suspense boundary or instant = false' };
    } else {
      build(project, 'production');
      await nextServer(project, 'production', '', check);
    }
  } finally { rmSync(project, { recursive: true, force: true }); }
}
console.log(JSON.stringify(report, null, 2));
