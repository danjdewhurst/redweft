import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium } from 'playwright';
import config from './catalogue/next.config.mjs';
import { build, nextServer, run, serve, staticServer } from './servers.mjs';
import { checkPages } from './pages.mjs';
import { checkInterrupted } from './interrupted.mjs';
import { checkEdits } from './edits.mjs';

const root = import.meta.dirname;
const native = join(root, 'native-build');
const [mode, fault] = process.argv.slice(2);
const usage = 'node compare.mjs export [--inject=stale-route] | dev [--inject=shutdown-write] | production [--inject=duplicate-write]';
const faults = { export: '--inject=stale-route', dev: '--inject=shutdown-write', production: '--inject=duplicate-write' };
if (process.argv.length > 4 || !Object.hasOwn(faults, mode) || (fault !== undefined && fault !== faults[mode])) {
  console.error(usage);
  process.exit(2);
}

const report = {
  version: 1, mode,
  reference: {
    router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack',
    cacheComponents: config.cacheComponents, trailingSlash: config.trailingSlash,
    skipTrailingSlashRedirect: config.skipTrailingSlashRedirect,
  },
  scenarios: {},
};
let active = 'setup';
async function check(name, inspect) {
  active = name;
  report.scenarios[name] = await inspect();
}

function versions() {
  const require = createRequire(import.meta.url);
  const { engines, dependencies, devDependencies } = require('./package.json');
  assert.equal(process.versions.node, engines.node, 'Use the pinned Node version');
  const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(npm, engines.npm, 'Use the pinned npm version');
  for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) {
    assert.equal(require(`${name}/package.json`).version, version, `Reinstall ${name} with npm ci`);
  }
  const blood = readFileSync(join(native, 'blood-version'), 'utf8').trim();
  assert.match(blood, /^blood 0\.0\.25 /);
  const redweft = readFileSync(join(native, 'revision'), 'utf8').trim();
  assert.match(redweft, /^[a-f0-9]{40}$/);
  return { node: process.versions.node, npm, ...dependencies, playwright: devDependencies.playwright, blood, redweft };
}

async function compare(project) {
  report.tools = versions();
  const profile = mode === 'dev' ? 'dev' : 'production';
  const studies = join(native, profile + '-studies');
  const tracker = join(native, profile + '-tracker');
  const exported = join(project, 'native-export');
  cpSync(join(root, 'catalogue'), project, { recursive: true });
  if (mode !== 'export') {
    cpSync(join(root, 'tracker/issues'), join(project, 'app/issues'), { recursive: true });
  }
  if (mode !== 'dev') {
    active = 'next.build';
    build(project, mode);
  }
  if (mode === 'export') {
    active = 'redweft.export';
    run(studies, ['export', exported], native);
    if (fault) {
      cpSync(join(exported, 'prints/ebb'), join(exported, 'prints/retired'), { recursive: true });
    }
  }

  active = 'chrome.launch';
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  report.tools.chrome = browser.version();
  try {
    for (const name of ['redweft', 'next']) {
      const pages = async origin => {
        await checkPages({ browser, origin, mode, name, check });
        await checkInterrupted({ browser, origin, name, check });
      };
      active = name + '.listen';
      if (mode === 'export') {
        await staticServer(name === 'next' ? join(project, 'out') : exported, pages);
        continue;
      }
      if (name === 'redweft') await serve(studies, ['serve'], native, pages);
      active = name + '.seed';
      const database = join(project, name + '.sqlite');
      const start = inspect => {
        active = name + '.tracker-listen';
        return name === 'next'
          ? nextServer(project, mode, database, inspect)
          : serve(tracker, ['serve', database, 'editor'], native, inspect);
      };
      await checkEdits({
        name, check, start, database, tracker, native,
        pages: name === 'next' ? pages : null,
        fault: name === 'redweft' ? fault : undefined,
      });
    }
  } finally {
    await browser.close();
  }
  if (mode === 'export') report.unsupported = ['persistent edit and retry on a static host'];
}

process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';
const project = mkdtempSync(join(root, '.run-'));
try {
  await compare(project);
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(`FAIL ${mode}/${active}: ${error.message}`);
  process.exitCode = 1;
} finally {
  rmSync(project, { recursive: true, force: true });
}
