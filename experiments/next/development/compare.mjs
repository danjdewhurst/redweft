import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { expected } from './expected.mjs';

const [name] = process.argv.slice(2), native = name === 'redweft';
if (!Object.hasOwn(expected, name) || process.argv.length !== 3) {
  console.error('usage  node experiments/next/development/compare.mjs redweft | next');
  process.exit(2);
}
const root = import.meta.dirname, project = dirname(root), repository = resolve(project, '../..');
const yard = join(project, '../astro/development');
const require = createRequire(join(project, 'package.json'));
assert.equal(process.versions.node, '26.15.1');
assert.equal(require('next/package.json').version, '16.5.3');
const env = { ...process.env, BLOOD_OFFLINE: '1', NEXT_TELEMETRY_DISABLED: '1', TZ: 'UTC' };
// Next.js finds its packages from a folder inside the project.
const work = mkdtempSync(native ? join(tmpdir(), 'yard-') : join(project, '.yard-'));
// Also after an interruption. A server stops before its folder goes.
process.on('exit', () => { if (server) group('SIGKILL'); rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
// Next.js runs its server in a second process, so a server here is a group of processes.
let server;
const group = signal => { try { process.kill(-server.pid, signal); } catch { /* It has stopped. */ } };
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => {
  if (!server) process.exit(1);
  server.once('exit', () => process.exit(1));
  server.kill();
  setTimeout(() => process.exit(1), 5000);
});
const read = path => readFileSync(join(work, path), 'utf8');
// Replace a file in one step, as an editor does.
function write(path, text) {
  writeFileSync(join(work, path + '.next~'), text);
  renameSync(join(work, path + '.next~'), join(work, path));
}
function edit(path, from, to) {
  const text = read(path);
  assert(text.includes(from), path + ' has no ' + from);
  write(path, text.replace(from, to));
}

const report = { version: 1, name, node: process.versions.node, cases: {} };
const wrong = [];
const tabs = {}, paths = { home: '/', visit: '/visit/', note: '/notes/ash/', desk: '/desk/?shift=late' };
const label = 'Test tile 27';

const plain = text => stripVTControlCharacters(text).replaceAll(work, '.').replace(/\.yard-\w+\//g, '');
const reload = async only => { await Promise.all(only.map(tab => tabs[tab].reload())); };
function record(title, found) {
  report.cases[title] = found;
  try { assert.deepEqual(found, expected[name][title], title); } catch (error) { wrong.push(error.message); }
}

const loads = new Map();
// The state that a developer cares about, and what the tab shows.
const look = page => page.evaluate(label => {
  const field = document.querySelector('#sample');
  const portal = document.querySelector('nextjs-portal')?.shadowRoot;
  const dialog = portal?.querySelector('[role=dialog], [data-nextjs-dialog]');
  const words = (dialog?.innerText ?? '').split('\n').map(line => line.trim()).filter(Boolean);
  // Keep the kind, the message and the place. Leave out the code below them.
  const code = words.findIndex(line => /^(Error:|>? *\d+ *\|)/.test(line));
  const kept = [window.yardDocument && 'document', field?.value === label && 'label', document.activeElement === field && field && 'focus', scrollY === 110 && 'scroll'].filter(Boolean);
  const text = [...document.querySelectorAll('h1, strong, section p, label, nav a')].filter(node => node.checkVisibility()).map(node => node.innerText.trim()).join(' / ') || document.body.innerText.trim().replace(/\s+/g, ' ').slice(0, 80) || 'blank';
  return {
    kept: kept.length === 4 ? 'all' : kept.join(', ') || 'nothing',
    text, accent: (getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || 'none') + (getComputedStyle(document.body).getPropertyValue('--malformed') ? ' from the malformed stylesheet' : ''),
    overlay: words.slice(0, code < 0 ? 4 : code).join(' / '),
  };
}, label).then(({ kept, text, accent, overlay }) => plain(`kept ${kept} | ${text} | ${accent}${overlay ? ' | overlay: ' + overlay : ''}`), () => 'no page');

async function prepare(page) {
  loads.set(page, 0);
  await page.evaluate(() => { window.yardDocument = true; });
  const field = page.locator('#sample');
  if (await field.count()) { await field.fill(label); await field.focus(); }
  await page.evaluate(() => window.scrollTo(0, 110));
}


// Make one change, and record all tabs. Look at them from the change on, and give a late reload time to come.
// Then wait for the expected view. It must stay for two more seconds, which is two polls of Redweft.
// If a tab ends as it began, also record another view that it had for a moment.
let log = '', address = '';
async function step(title, change, { only = Object.keys(tabs), fresh = true } = {}) {
  if (fresh) for (const tab of only) await prepare(tabs[tab]);
  else for (const tab of only) loads.set(tabs[tab], 0);
  const views = async () => Object.fromEntries(await Promise.all(only.map(async tab => [tab, await look(tabs[tab]) + (loads.get(tabs[tab]) ? ` | loaded ${loads.get(tabs[tab])}x` : '')])));
  const before = await views(), moments = {};
  const watch = async ms => {
    await delay(ms);
    const now = await views();
    for (const tab of only) if (now[tab] !== before[tab]) moments[tab] ??= now[tab];
    return now;
  };
  log = '';
  const more = await change() ?? {};
  for (const end = Date.now() + 2500; Date.now() < end;) await watch(50);
  const wanted = expected[name][title];
  const same = now => only.every(tab => now[tab] === wanted?.[tab]);
  let now = await watch(0);
  for (let i = 0; i < 60 && wanted && !same(now); i++) now = await watch(100);
  for (let i = 0; i < 10; i++) {
    const next = await watch(200);
    if (wanted && !same(next)) { now = next; break; }
    if (!wanted) now = next;
  }
  for (const tab of only) if (now[tab] === before[tab] && moments[tab]) now[tab] += ' | for a moment: ' + moments[tab];
  const lines = plain(log).split('\n').map(line => line.trim());
  const told = [...new Set(lines.filter(line => /^(⨯|⚠|\w+_\w+ {2}|Error:|\.\/)|Found a change|Restarting/.test(line)))];
  if (process.env.CAPTURE_DIR && title === 'broken component') await tabs.home.screenshot({ path: join(process.env.CAPTURE_DIR, `yard-broken-${name}.png`) });
  // What a new reader gets from the server at this moment.
  for (const [key, ask] of Object.entries(more)) now[key] = await ask();
  if (told.length) now.terminal = told;
  record(title, now);
}
const fetched = path => async () => {
  const reply = await fetch(address + path, { signal: AbortSignal.timeout(15_000) });
  return reply.status + ' ' + ((await reply.text()).replaceAll('<!-- -->', '').match(/(Evening|Night) shift|Open on \w+/)?.[0] ?? 'no text');
};
let browser;
async function open(origin) {
  address = origin;
  const context = await browser.newContext({ viewport: { width: 320, height: 380 } });
  for (const [tab, path] of Object.entries(paths)) {
    await tabs[tab]?.close();
    tabs[tab] = await context.newPage();
    tabs[tab].on('domcontentloaded', page => loads.set(page, (loads.get(page) ?? 0) + 1));
    tabs[tab].setDefaultTimeout(15_000);
    await tabs[tab].goto(origin + path);
    await tabs[tab].waitForLoadState(native ? 'load' : 'networkidle');
  }
}

async function serve(program, args, exercise) {
  const child = server = spawn(program, args, { cwd: work, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const exit = once(child, 'exit');
  let all = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { all += data; log += data; });
  try {
    for (let i = 0; i < 300 && !(all.match(/http:\/\/127\.0\.0\.1:\d+/) && (native || all.includes('Ready in'))); i++) {
      assert(child.exitCode === null, 'The server stopped: ' + all);
      await delay(100);
    }
    await exercise(all.match(/http:\/\/127\.0\.0\.1:\d+/)[0]);
  } finally {
    child.kill();
    const force = setTimeout(() => group('SIGKILL'), 5000);
    await exit;
    clearTimeout(force);
    group('SIGKILL');
    server = undefined;
  }
}

// The edits that both sides have.
async function shared({ sheet, seal, visit }) {
  await step('stylesheet', () => edit(sheet, '#ac4728', '#185998'));
  await step('shared component', () => edit(seal, 'Spring firing', 'Autumn firing'));
  await step('page text', () => edit(visit, 'Fridays', 'Sundays'));
  await step('data', () => edit('notes/ash.md', 'Ash glaze', 'Green glaze'));
  if (!native) await step('data, reload by hand', () => reload(['home', 'note']), { only: ['home', 'note'] });
  await step('invalid data', () => edit('notes/ash.md', 'draft: false', 'draft: unknown'));
  if (!native) await step('invalid data, reload by hand', () => reload(['home', 'note']), { only: ['home', 'note'] });
  await step('repaired data', () => edit('notes/ash.md', 'draft: unknown', 'draft: false'), { fresh: native });
  if (!native) await step('repaired data, reload by hand', () => reload(['home', 'note']), { only: ['home', 'note'], fresh: false });
  await step('next edit of the data', () => edit('notes/ash.md', 'Green glaze', 'Blue glaze'));
  if (!native) await step('next edit of the data, reload by hand', () => reload(['home', 'note']), { only: ['home', 'note'] });
  await step('broken component', () => edit(seal, '</strong>', '</strng>'));
  await step('repaired component', () => edit(seal, '</strng>', '</strong>'), { fresh: false });
  await step('next edit of the component', () => edit(seal, 'Autumn firing', 'Winter firing'));
  // The property shows which tabs use the file with the extra brace.
  const sound = 'body { margin: 0; }', malformed = 'body { margin: 0; --malformed: 1; } }';
  await step('broken stylesheet', () => edit(sheet, sound, malformed));
  await step('repaired stylesheet', () => edit(sheet, malformed, sound), { fresh: false });
  await step('next edit of the stylesheet', () => edit(sheet, '#185998', '#2f7a4f'));
}

async function next(origin) {
  await open(origin);
  await shared({ sheet: 'app/yard.css', seal: 'app/Seal.jsx', visit: 'app/visit/hours.json' });
  const sample = 'app/Sample.jsx';
  await step('client component', () => edit(sample, 'Sample label', 'Tile label'));
  await step('client component, one more hook', () => edit(sample, "useState('');", "useState('');\n  useState(0);"));
  await step('client component, broken', () => edit(sample, '</label>;', '<label>;'));
  await step('client component, repaired', () => edit(sample, '<label>;', '</label>;'), { fresh: false });
  await step('client component, throws', () => edit(sample, '  return <label>', "  if (text !== '') throw new Error('Test failure');\n  return <label>"));
  await step('client component, no longer throws', () => edit(sample, "  if (text !== '') throw new Error('Test failure');\n", ''), { fresh: false });
  await step('request-time page', () => edit('app/desk/page.jsx', 'Evening', 'Night'));
  const page = read('app/visit/page.jsx');
  await step('route removed', () => { rmSync(join(work, 'app/visit/page.jsx')); return { 'new request for /visit/': fetched('/visit/') }; });
  await step('route restored', () => { write('app/visit/page.jsx', page); return { 'new request for /visit/': fetched('/visit/') }; }, { fresh: false });
  await step('configuration', () => edit('next.config.mjs', 'devIndicators: false', 'devIndicators: false, poweredByHeader: false'));
}

const build = (...args) => {
  const run = spawnSync('blood', ['build', 'integration.development.main', '--dev', '--frozen', '-o', join(work, 'yard')], { cwd: join(work, 'source'), env, encoding: 'utf8', timeout: 600_000 });
  assert.ifError(run.error);
  return [run.status, ...(run.stdout + run.stderr).split('\n').filter(line => /rejected|refused|error/i.test(line)).map(line => line.replaceAll(work, '.').slice(0, 160))];
};
async function redweft(origin) {
  await open(origin);
  await shared({ sheet: 'src/yard.css', seal: 'src/Seal.html', visit: 'pages/visit.md' });
  const page = read('pages/visit.md');
  await step('route removed', () => { rmSync(join(work, 'pages/visit.md')); return { 'new request for /visit/': fetched('/visit/') }; });
  await step('route restored', () => { write('pages/visit.md', page); return { 'new request for /visit/': fetched('/visit/') }; }, { fresh: false });
  // Blood code needs a build and a new process. The tabs stay open during each build.
  const code = 'source/tests/src/development.blood', desk = { 'new request for /desk/': fetched(paths.desk) };
  await step('request-time page', () => { edit(code, '"Evening shift" }', '"Night shift" }'); return desk; });
  await step('broken Blood code', () => { edit(code, '"Night shift" }', '"Night shift }'); record('broken Blood code, build', build()); return desk; });
  await step('repaired Blood code', () => { edit(code, '"Night shift }', '"Night shift" }'); record('repaired Blood code, build', build()); return desk; });
  // Mark the tabs now, before the server stops.
  for (const tab of Object.values(tabs)) await prepare(tab);
}

try {
  const { chromium } = require('playwright');
  browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  report.browser = browser.version();
  for (const entry of ['notes', 'pages', 'src']) if (native || entry === 'notes') cpSync(join(yard, entry), join(work, entry), { recursive: true });
  if (native) {
    // Build from a copy, so that the code edits do not touch this checkout.
    for (const file of execFileSync('git', ['ls-files', '-z'], { cwd: repository, encoding: 'utf8' }).split('\0').filter(file => file && !file.startsWith('experiments/'))) {
      mkdirSync(dirname(join(work, 'source', file)), { recursive: true });
      cpSync(join(repository, file), join(work, 'source', file));
    }
    record('build', build());
    assert.equal(report.cases.build[0], 0, report.cases.build.join('\n'));
    await serve(join(work, 'yard'), ['dev'], redweft);
    const old = address;
    await serve(join(work, 'yard'), ['dev'], async origin => {
      address = origin;
      await step('new server, old tabs', () => ({ address: () => origin === old ? 'the same' : 'another port', 'new request for /desk/': fetched(paths.desk) }), { fresh: false });
      await open(origin);
      await step('new server, new tabs', () => {});
    });
  } else {
    for (const entry of ['app', 'next.config.mjs']) cpSync(join(root, entry), join(work, entry), { recursive: true });
    cpSync(join(yard, 'src/yard.css'), join(work, 'app/yard.css'));
    writeFileSync(join(work, 'package.json'), '{ "private": true }\n');
    await serve(process.execPath, [require.resolve('next/dist/bin/next'), 'dev', '-H', '127.0.0.1', '-p', '0'], next);
  }
} finally {
  await browser?.close();
}
console.log(JSON.stringify(report, null, 2));
assert.deepEqual(Object.keys(report.cases), Object.keys(expected[name]), 'The list of cases differs');
assert.equal(wrong.length, 0, wrong.join('\n'));
