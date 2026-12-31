import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, nextServer, serve } from '../servers.mjs';
import { trace } from '../../prefetch/trace.mjs';

const [name, binary] = process.argv.slice(2);
const native = name === 'redweft';
if (native ? process.argv.length !== 4 : !['default', 'components'].includes(name) || process.argv.length !== 3) {
  console.error('usage  node prefetch/compare.mjs default|components | redweft PATH_TO_FERRY');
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
    report.normal = await trace(browser, origin, name);
    report.saver = await trace(browser, origin, name, true);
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
  const cacheComponents = name === 'components';
  const settings = { cacheComponents, ...(cacheComponents ? { partialPrefetching: true } : {}),
    trailingSlash: true, devIndicators: false, experimental: { cpus: 2 } };
  report.reference = { router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack', settings };
  const project = mkdtempSync(join(root, '../.ferry-'));
  try {
    cpSync(join(root, 'app'), join(project, 'app'), { recursive: true });
    if (cacheComponents) {
      writeFileSync(join(project, 'app/lock/loading.jsx'),
        'export default function Loading() { return <p>Checking the lock…</p>; }');
    }
    mkdirSync(join(project, 'public'));
    cpSync(join(root, '../../prefetch/departures.css'), join(project, 'public/departures.css'));
    writeFileSync(join(project, 'next.config.mjs'), 'export default ' + JSON.stringify(settings));
    build(project, 'production');
    await nextServer(project, 'production', '', check);
  } finally { rmSync(project, { recursive: true, force: true }); }
}
console.log(JSON.stringify(report, null, 2));
