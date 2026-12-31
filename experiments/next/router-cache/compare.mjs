// Run the pinned reference and the independent Blood executable separately.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, nextServer, serve } from '../servers.mjs';
import { inspect } from './browser.mjs';

const [name, binary] = process.argv.slice(2);
const native = name === 'redweft';
if (native ? !binary || process.argv.length !== 4 :
    !['default', 'components'].includes(name) || process.argv.length !== 3) {
  console.error('usage  node router-cache/compare.mjs default|components | redweft PATH_TO_SERVER');
  process.exit(2);
}

const root = import.meta.dirname;
const require = createRequire(import.meta.url);
const { engines, dependencies, devDependencies } = require('../package.json');
const tools = { node: process.versions.node, playwright: require('playwright/package.json').version };
assert.equal(tools.node, engines.node);
assert.equal(tools.playwright, devDependencies.playwright);
const report = { version: 1, name, tools, mode: 'production' };
process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';

async function check(origin, races = false) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try {
    tools.chrome = browser.version();
    report.checks = { ...report.checks, ...await inspect(browser, origin, name, races) };
  } finally {
    await browser.close();
  }
}

if (native) {
  // The delayed edit and the normal action must each start on edition one.
  for (const race of ['moving', 'stationary']) {
    await serve(resolve(binary), [], root, origin => check(origin, race));
  }
  await serve(resolve(binary), [], root, check);
} else {
  tools.npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(tools.npm, engines.npm);
  for (const [pkg, pin] of Object.entries(dependencies)) {
    tools[pkg] = require(pkg + '/package.json').version;
    assert.equal(tools[pkg], pin, pkg);
  }
  const cacheComponents = name === 'components';
  const settings = {
    cacheComponents, ...(cacheComponents ? { partialPrefetching: true } : {}),
    trailingSlash: true, devIndicators: false, experimental: { cpus: 2 },
  };
  report.reference = { router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack', settings };
  const project = mkdtempSync(join(root, '../.run-'));
  try {
    cpSync(join(root, 'app'), join(project, 'app'), { recursive: true });
    cpSync(join(root, '../catalogue/app/studies.css'), join(project, 'app/studies.css'));
    writeFileSync(join(project, 'next.config.mjs'), 'export default ' + JSON.stringify(settings));
    writeFileSync(join(project, 'edition.txt'), 'First edition');
    build(project, 'production');
    await nextServer(project, 'production', '', check);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}
console.log(JSON.stringify(report, null, 2));
