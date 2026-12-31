import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { build, nextServer, run, serve } from '../servers.mjs';
import { exercise } from './browser.mjs';

const [name, binary] = process.argv.slice(2);
const native = name === 'redweft';
if (native ? !binary || process.argv.length !== 4 : name !== 'next' || process.argv.length !== 3) {
  console.error('usage  node forms/compare.mjs next | redweft PATH_TO_SERVER');
  process.exit(2);
}

const root = import.meta.dirname;
const require = createRequire(import.meta.url);
const { engines, dependencies, devDependencies } = require('../package.json');
const tools = { node: process.versions.node, playwright: require('playwright/package.json').version };
assert.equal(tools.node, engines.node);
assert.equal(tools.playwright, devDependencies.playwright);
const report = { version: 1, name, mode: 'production', tools, checks: [] };
const project = mkdtempSync(join(root, '../.run-'));
const file = join(project, 'issues.sqlite');
const initial = 'Fix keyboard navigation';
const other = 'Update the handbook';

function reference() {
  tools.npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(tools.npm, engines.npm);
  for (const [pkg, pin] of Object.entries(dependencies)) {
    tools[pkg] = require(pkg + '/package.json').version;
    assert.equal(tools[pkg], pin, pkg);
  }
  const settings = { cacheComponents: false, devIndicators: false, trailingSlash: true, experimental: { cpus: 2 } };
  report.reference = { router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack', settings };
  cpSync(join(root, 'app'), join(project, 'app'), { recursive: true });
  writeFileSync(join(project, 'next.config.mjs'), 'export default ' + JSON.stringify(settings));
  process.env.NEXT_TELEMETRY_DISABLED = '1';
  process.env.RAYON_NUM_THREADS = '2';
  build(project, 'production');
  const db = new DatabaseSync(file);
  try {
    db.exec('CREATE TABLE issues(id INTEGER PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL)');
    const insert = db.prepare('INSERT INTO issues VALUES (?, ?, ?)');
    insert.run(1, initial, 'open');
    insert.run(2, other, 'closed');
  } finally {
    db.close();
  }
}

// Keep one independent observer through restarts. Rewriting an identical
// row would pass a title check but would still advance data_version.
function observer(db) {
  let title = initial;
  const version = () => db.prepare('PRAGMA data_version').get().data_version;
  let last = version();
  return {
    other, get title() { return title; },
    verify(next = title) {
      const rows = db.prepare('SELECT id, title, state FROM issues ORDER BY id').all();
      assert.deepEqual(rows.map(row => ({ ...row })), [
        { id: 1, title: next, state: 'open' }, { id: 2, title: other, state: 'closed' },
      ]);
      const now = version();
      assert.equal(now !== last, next !== title, 'Unexpected SQLite commit or missing write');
      last = now;
      title = next;
    },
  };
}

try {
  if (native) run(resolve(binary), ['seed', file], root);
  else reference();
  const db = new DatabaseSync(file, { readOnly: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try {
    tools.chrome = browser.version();
    const store = observer(db);
    for (const phase of ['reader', 'editor', 'restart']) {
      const role = phase === 'reader' ? phase : 'editor';
      const inspect = origin => exercise({ browser, origin, report, store, phase });
      store.verify();
      if (native) await serve(resolve(binary), ['serve', file, role], root, inspect);
      else {
        process.env.FORM_ROLE = role;
        await nextServer(project, 'production', file, inspect);
      }
      store.verify();
    }
  } finally {
    await browser.close();
    db.close();
  }
} finally {
  rmSync(project, { recursive: true, force: true });
}
console.log(JSON.stringify(report, null, 2));
