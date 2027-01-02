import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { expected as first } from './expected.mjs';
import { expected as second } from '../../astro/errors/expected.mjs';
import { reference } from '../../endpoints/project.mjs';
import { build, nextServer, run, serve } from '../servers.mjs';

const [name, binary] = process.argv.slice(2);
const expected = { ...first, ...second };
const native = name === 'redweft', next = name === 'next', astro = !native && !next;
if (!Object.hasOwn(expected, name) || process.argv.length !== (native ? 4 : 3)) {
  console.error('usage  node errors/compare.mjs next | baseline | upgrade | redweft PATH_TO_SERVER');
  process.exit(2);
}
// The two Astro pins have their own packages, and their pages are in experiments/astro/errors.
const pin = astro ? reference(name, '') : undefined;
const root = astro ? join(import.meta.dirname, '../../astro/errors') : import.meta.dirname;
const require = pin?.require ?? createRequire(import.meta.url);
const { chromium } = require('playwright');
const { engines, dependencies } = createRequire(import.meta.url)('../package.json');
assert.equal(process.versions.node, engines.node);
const project = mkdtempSync(join(import.meta.dirname, '../.run-'));
const at = file => join(project, file);
const set = (file, on) => on ? writeFileSync(at(file), '') : rmSync(at(file), { force: true });
const report = { version: 1, name, node: process.versions.node, cases: {} };
const wrong = [];
function record(label, found) {
  report.cases[label] = found;
  try { assert.deepEqual(found, expected[name][label], label); } catch (error) { wrong.push(error.message); }
}

// The layouts of the references read a flag. A Redweft layout is a file, and it fails without the place for the page.
const layout = native ? 'templates/layout.html' : '', yard = native ? 'templates/yard/layout.html' : '';
const saved = {};
function breakLayout(file, flag, on) {
  if (!native) return set(flag, on);
  saved[file] ??= readFileSync(at(file), 'utf8');
  writeFileSync(at(file), on ? 'private-layout without a place for the page' : saved[file]);
}
const broken = on => { set('broken', on); breakLayout(yard, 'broken', on); };

// What a reader sees: the heading, the berth list around it, the text of a region, and the controls.
const view = page => page.evaluate(() => {
  // Chrome shows its own page for an error that has no content.
  if (location.protocol === 'chrome-error:') return 'browser error page';
  const shown = selector => [...document.querySelectorAll(selector)].filter(node => node.checkVisibility()).map(node => node.textContent.trim());
  return [...shown('h1'), ...shown('main p'), ...shown('main button, main a')].join(' | ') || document.body.innerText.trim().slice(0, 60) || 'blank';
});
const stable = async (page, ready = () => true) => {
  let last;
  for (let i = 0; i < 100; i++) {
    const now = await view(page).catch(() => undefined);
    if (now !== undefined && now === last && ready(now)) return now;
    last = now;
    await page.waitForTimeout(120);
  }
  assert.fail('The page does not settle: ' + last);
};

let browser, secrets = 0, replies = 0;
// Chrome does not give the driver the bytes of a stream, or of a visit that became a document
// load. Send the same request outside the browser, before the case changes the server.
// Only a case that expects a cut reply may have one.
async function again(reply, mayCut) {
  const request = reply.request(), headers = await request.allHeaders();
  for (const name of Object.keys(headers)) if (/^(:|host$|connection$|accept-encoding$)/.test(name)) delete headers[name];
  // A stream must start before its region ends, as it did in the browser.
  const held = reply.url().includes('/tides/') && existsSync(at('release'));
  if (held) set('release', false);
  const second = await fetch(reply.url(), { headers, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  if (held) set('release', true);
  const facts = [second.status, second.headers.get('content-type')], decoder = new TextDecoder();
  let text = '', cut = false;
  try {
    for await (const part of second.body) text += decoder.decode(part, { stream: true });
  } catch (error) {
    if (!mayCut || error.message !== 'terminated') throw error;
    cut = true;
  }
  assert.deepEqual(facts, [reply.status(), reply.headers()['content-type'] ?? null], 'Another reply for ' + reply.url());
  replies++;
  if (text.includes('private-')) secrets++;
  return cut;
}
async function open(origin, javaScriptEnabled = true) {
  const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 1024, height: 720 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const log = [], checks = [], unread = [];
  page.on('response', reply => {
    const type = reply.request().resourceType();
    if (type !== 'document' && type !== 'fetch') return;
    const line = type + ' ' + reply.status() + ' ' + new URL(reply.url()).pathname;
    log.push(line);
    checks.push(reply.text().then(text => {
      replies++;
      if (text.includes('private-')) secrets++;
    }, () => unread.push(reply)));
  });
  // Call this before the server changes, so that a second request gets the same failure.
  const drain = async (mayCut = false) => {
    await Promise.all(checks.splice(0));
    let cut = false;
    for (const reply of unread.splice(0)) cut = await again(reply, mayCut) || cut;
    return cut;
  };
  return { page, log, drain, close: async mayCut => { const cut = await drain(mayCut); await context.close(); return cut; } };
}

// Visit one address directly, without scripts, and from the start page.
const visits = [
  ['page', '/berths/7/', 'Berth 7'], ['missing record', '/berths/99/', 'Berth 99'], ['failed page', '/berths/12/', 'Berth 12'],
  ['failed layout', '/yard/', 'Yard'], ['unknown address', '/nowhere/', 'Nowhere'],
];
async function visit(origin) {
  for (const [label, path, link] of visits) {
    const plain = await open(origin, false);
    const reply = await plain.page.goto(origin + path);
    record(label + ', no scripts', [reply.status(), await stable(plain.page)]);
    await plain.close();

    const direct = await open(origin);
    const first = await direct.page.goto(origin + path);
    await direct.page.waitForLoadState('networkidle');
    record(label + ', direct', [first.status(), await stable(direct.page)]);
    await direct.close();

    record(label + ', soft', await soft(origin, link, path));
  }
}
async function soft(origin, link, path) {
  const { page, log, close } = await open(origin);
  await page.goto(origin);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Notes').fill('Ask about the rope');
  log.length = 0;
  await page.getByRole('link', { name: link, exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + path);
  await page.waitForLoadState('networkidle');
  const seen = await stable(page, text => !text.startsWith('Start'));
  const result = [log.join(', '), seen, 'notes ' + (await notes(page) ? 'kept' : 'lost'), 'focus ' + await focus(page)];
  await close();
  return result;
}
const notes = async page => await page.getByLabel('Notes').count() > 0 && await page.getByLabel('Notes').inputValue() === 'Ask about the rope';
const focus = page => page.evaluate(() => document.activeElement.localName);

// Fail, try again while it still fails, repair it, and try again.
async function recover(origin) {
  const { page, log, drain, close } = await open(origin);
  await page.goto(origin + '/berths/7/');
  await page.getByLabel('Notes').fill('Ask about the rope');
  await page.getByLabel('Filter').fill('north');
  const go = async name => { await page.getByRole('link', { name, exact: true }).first().click(); await page.waitForLoadState('networkidle'); return stable(page); };
  const filter = async () => await page.getByLabel('Filter').count() && await page.getByLabel('Filter').inputValue() ? 'kept' : 'lost';
  await drain();
  broken(true);
  const again = page.getByText('Try again', { exact: true });
  // The old and the new error look the same, so wait for the reply.
  const retry = async () => {
    await Promise.all([page.waitForResponse(reply => new URL(reply.url()).pathname === '/berths/12/'), again.click()]);
    await page.waitForLoadState('networkidle');
  };
  log.length = 0;
  record('retry, failed visit', [await go('Berth 12'), 'filter ' + await filter()]);
  const entries = await page.evaluate(() => history.length);
  await retry();
  record('retry, still broken', [await stable(page)]);
  await drain();
  broken(false);
  if (next) {
    await page.getByText('Reset only', { exact: true }).click();
    await page.waitForLoadState('networkidle');
    record('retry, reset without a new request', [await stable(page)]);
  }
  await retry();
  record('retry, repaired', [await stable(page, text => text.startsWith('Berth 12')), 'notes ' + (await notes(page) ? 'kept' : 'lost'), 'filter ' + await filter(),
    'history ' + (await page.evaluate(() => history.length) - entries), log.join(', ')]);

  // The page fails again. Leave it, repair it, and go Back.
  await drain();
  broken(true);
  record('leave a failed page', [await go('Berth 7'), await go('Berth 12'), await go('Berth 7')]);
  await drain();
  broken(false);
  log.length = 0;
  await page.goBack();
  await page.waitForLoadState('networkidle');
  record('back after a repair', [await stable(page), 'notes ' + (await notes(page) ? 'kept' : 'lost'), log.join(', ')]);
  record('link after a repair', [await go('Berth 7'), await go('Berth 12')]);
  await close();
}

// Look before and after the end of a stream.
async function stream(origin, label, path, fails, scripts, from) {
  set('release', false);
  broken(fails);
  const { page, log, close } = await open(origin, scripts);
  if (from) {
    await page.goto(origin);
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Notes').fill('Ask about the rope');
    // The router can keep the old page, so wait until the stream has started.
    await Promise.all([page.waitForResponse(reply => new URL(reply.url()).pathname === path), page.getByRole('link', { name: from, exact: true }).click()]);
  } else page.goto(origin + path, { waitUntil: 'commit' }).catch(() => {});
  const waits = native && path.includes('late') || astro ? text => text !== 'blank' : text => text.includes('Waiting');
  const before = await stable(page, waits);
  set('release', true);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  const robots = await page.locator('meta[name=robots]').first().getAttribute('content', { timeout: 200 }).catch(() => null);
  const found = [log.filter(line => line.endsWith(path)).join(', '), before, await stable(page), ...robots ? ['robots ' + robots] : [], ...from ? ['notes ' + (await notes(page) ? 'kept' : 'lost')] : []];
  if (await close(astro && (fails || path.includes('late')))) found.push('reply cut');
  record(label, found);
  broken(false);
}

// Errors and missing pages on a page that the server saves.
async function saves(origin) {
  const get = async path => {
    const reply = await fetch(origin + path, { signal: AbortSignal.timeout(20_000) }), text = await reply.text();
    replies++;
    if (text.includes('private-')) secrets++;
    return reply.status + ' ' + (reply.headers.get('x-nextjs-cache') ?? reply.headers.get('x-astro-cache') ?? reply.headers.get('test-cache') ?? 'no mark') + ' ' + (text.match(/<h1>(.*?)<\/h1>/)?.[1].replaceAll('<!-- -->', '') ?? 'no heading');
  };
  set('broken', true);
  const failed = [await get('/lists/a/'), await get('/lists/a/')];
  set('broken', false);
  record('saved page after an error', [...failed, await get('/lists/a/'), await get('/lists/a/')]);
  set('broken', true);
  record('saved page during an error', [await get('/lists/a/')]);
  set('broken', false);
  const missing = [await get('/lists/new/'), await get('/lists/new/')];
  set('new-list', true);
  record('record added after a 404', [...missing, await get('/lists/new/')]);
}

try {
  cpSync(join(import.meta.dirname, 'app/book.css'), at(native ? 'book.css' : astro ? 'public/book.css' : 'app/book.css'));
  if (native) cpSync(join(root, 'templates'), at('templates'), { recursive: true });
  else if (astro) {
    for (const entry of ['src', 'astro.config.mjs']) cpSync(join(root, entry), at(entry), { recursive: true });
    cpSync(join(pin.project, 'package.json'), at('package.json'));
    symlinkSync(join(pin.project, 'node_modules'), at('node_modules'), 'dir');
    run(process.execPath, [pin.cli, 'build'], project, pin.env);
  } else {
    for (const [pkg, pin] of Object.entries(dependencies)) assert.equal(require(pkg + '/package.json').version, pin, pkg);
    cpSync(join(root, 'app'), at('app'), { recursive: true });
    for (const file of ['facts.js', 'next.config.mjs']) cpSync(join(root, file), at(file));
    Object.assign(process.env, { NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2' });
    build(project, 'production');
  }
  browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  report.chrome = browser.version();
  const inspect = async origin => {
    broken(true);
    await visit(origin);
    broken(false);
    await recover(origin);
    for (const [label, path, fails, from] of [['stream', '/tides/', false, 'Tides'], ['stream fails', '/tides/', true, 'Tides'], ['stream finds no record', '/tides/late/', false]]) {
      await stream(origin, label + ', no scripts', path, fails, false);
      await stream(origin, label + ', direct', path, fails, true);
      if (from) await stream(origin, label + ', soft', path, fails, true, from);
    }
    await saves(origin);
    breakLayout(layout, 'root-broken', true);
    await visitRoot(origin);
    breakLayout(layout, 'root-broken', false);
  };
  if (native) await serve(resolve(binary), [], project, inspect);
  else if (astro) await pin.serve(process.execPath, ['dist/server/entry.mjs'], project, inspect);
  else await nextServer(project, 'production', '', inspect);
} finally {
  await browser?.close();
  rmSync(project, { recursive: true, force: true });
}
async function visitRoot(origin) {
  for (const scripts of [false, true]) {
    const { page, close } = await open(origin, scripts);
    const [reply] = await Promise.all([page.waitForResponse(origin + '/berths/7/'), page.goto(origin + '/berths/7/').catch(error => {
      // An error status without content is a failed navigation for Chrome.
      if (!error.message.includes('ERR_HTTP_RESPONSE_CODE_FAILURE')) throw error;
    })]);
    await page.waitForLoadState('networkidle');
    record('failed root layout, ' + (scripts ? 'direct' : 'no scripts'), [reply.status(), await stable(page)]);
    await close();
  }
  // Open the book first. The layout breaks later.
  breakLayout(layout, 'root-broken', false);
  const { page, log, close } = await open(origin);
  await page.goto(origin);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Notes').fill('Ask about the rope');
  breakLayout(layout, 'root-broken', true);
  log.length = 0;
  await page.getByRole('link', { name: 'Berth 7', exact: true }).click();
  // The empty error of Astro leaves the browser on a page of its own.
  if (!astro) await page.waitForURL(origin + '/berths/7/');
  const seen = await stable(page, text => !text.startsWith('Start'));
  await page.waitForLoadState('networkidle');
  record('failed root layout, soft', [log.join(', '), seen, 'notes ' + (await notes(page) ? 'kept' : 'lost')]);
  await close();
}
assert(!existsSync(project));
console.log(JSON.stringify(report, null, 1));
// The error texts contain `private-`. No page, script data or router reply may have them.
assert(replies > 50, 'Only ' + replies + ' replies were read');
assert.equal(secrets, 0, 'An error text reached the browser');
assert.deepEqual(Object.keys(report.cases), Object.keys(expected[name]), 'The list of cases differs');
assert.equal(wrong.length, 0, wrong.join('\n'));
