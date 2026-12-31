// Run each application independently from a clean temporary project.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, nextServer, run, staticServer } from '../servers.mjs';
import { inspect } from './browser.mjs';

const [mode, binary] = process.argv.slice(2);
const native = mode === 'redweft';
if (native ? !binary || process.argv.length !== 4 :
    !['production', 'export', 'dev'].includes(mode) || process.argv.length !== 3) {
  console.error('usage  node scripts/compare.mjs dev|production|export | redweft PATH_TO_BUILDER');
  process.exit(2);
}

const require = createRequire(import.meta.url);
const { engines, dependencies, devDependencies } = require('../package.json');
const tools = { node: process.versions.node, playwright: require('playwright/package.json').version };
assert.equal(tools.node, engines.node);
assert.equal(tools.playwright, devDependencies.playwright);
const report = { version: 1, mode, tools };
const root = import.meta.dirname;
const project = mkdtempSync(join(root, '../.run-lights-'));
const copy = file => cpSync(join(root, file), join(project, file), { recursive: true });
let active = 'build';

async function check(origin) {
  active = 'browser';
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try {
    tools.chrome = browser.version();
    report.checks = await inspect(browser, origin, mode, scenario => { active = scenario; });
  } finally {
    await browser.close();
  }
}

try {
  copy('public');
  if (native) {
    copy('init.js');
    run(resolve(binary), [], project);
    await staticServer(join(project, 'native'), check);
  } else {
    tools.npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
    assert.equal(tools.npm, engines.npm);
    for (const [name, pin] of Object.entries(dependencies)) {
      tools[name] = require(name + '/package.json').version;
      assert.equal(tools[name], pin, name);
    }
    process.env.NEXT_TELEMETRY_DISABLED = '1';
    process.env.RAYON_NUM_THREADS = '2';
    copy('app');
    cpSync(join(root, '../catalogue/next.config.mjs'), join(project, 'next.config.mjs'));
    report.reference = { router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack', cacheComponents: false };
    if (mode !== 'dev') build(project, mode);
    if (mode === 'export') await staticServer(join(project, 'out'), check);
    else await nextServer(project, mode, '', check);
  }
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error('FAIL ' + mode + '/' + active, error);
  process.exitCode = 1;
} finally {
  rmSync(project, { recursive: true, force: true });
}
