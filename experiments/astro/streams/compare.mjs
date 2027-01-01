import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { reference } from '../../endpoints/project.mjs';
import { expected } from './expected.mjs';

const [name, binary] = process.argv.slice(2);
const native = name === 'redweft';
if (!Object.hasOwn(expected, name) || process.argv.length !== (native ? 4 : 3)) {
  console.error('usage  node experiments/astro/streams/compare.mjs baseline | upgrade | redweft PATH_TO_SERVER');
  process.exit(2);
}
const root = import.meta.dirname;
// Redweft uses only the browser driver of this installation.
const { project, require, env, cli, serve } = reference(native ? 'baseline' : name, native ? resolve(binary) : '');
const work = mkdtempSync(join(tmpdir(), 'hives-'));
let held = false;
const flag = (file, on) => {
  if (file === 'release') held = !on;
  on ? writeFileSync(join(work, file), '') : rmSync(join(work, file), { force: true });
};
const report = { version: 1, name, node: process.versions.node, cases: {} };
const wrong = [];
function record(label, found) {
  report.cases[label] = found;
  try { assert.deepEqual(found, expected[name][label], label); } catch (error) { wrong.push(error.message); }
}

// What a reader sees and where they are.
const sketch = () => {
  const main = document.querySelector('main');
  const shown = (main?.innerText ?? '').split('\n').map(line => line.trim()).filter(Boolean);
  const notes = document.querySelector('header input');
  const at = document.activeElement;
  return [location.pathname, main ? shown.join(' / ') || 'empty' : 'only ' + (document.body?.innerText.trim() || 'an empty page'), 'title ' + document.title, 'notes ' + (notes?.value || 'empty'), 'focus ' + (at.localName === 'a' ? at.textContent : at.localName),
    ...document.documentElement.innerHTML.includes('private-') ? ['private text'] : []].join(' | ');
};
// Poll for the expected answer for up to five seconds.
// Without one, as for a new case, look once after a second.
async function until(wanted, ask) {
  if (wanted === undefined) { await delay(1000); return ask(); }
  for (let i = 0; i < 50; i++, await delay(100)) if (await ask() === wanted) return wanted;
  return 'after the limit: ' + await ask();
}
// Wait for the expected view. Then look again five times in 300 ms, and record any other view.
async function view(page, wanted, tidy) {
  const look = async () => tidy(await page.evaluate(sketch).catch(() => 'no page'));
  const found = await until(wanted, look);
  for (let i = 0; i < 5 && found === wanted; i++) {
    await delay(60);
    const now = await look();
    if (now !== wanted) return now;
  }
  return found;
}
// Write down each view of this document from now on, at every change and every frame.
const watch = page => page.evaluate(`{
  const sketch = ${sketch}, views = window.hiveViews = [sketch()];
  const note = () => { const now = sketch(); if (now !== views.at(-1)) views.push(now); };
  new MutationObserver(note).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  for (const type of ['focusin', 'focusout', 'popstate']) addEventListener(type, note, true);
  const turn = () => { note(); requestAnimationFrame(turn); };
  turn();
}`);
const parts = text => ['Hive report</h1>', 'Counting the frames', 'Nine frames', 'No frame count', 'Next visit', '</html>', 'private-', 'Internal server error']
  .filter(part => text.includes(part)).map(part => part === '</html>' ? 'end of page' : part.replace('</h1>', '')).join(', ') || 'nothing';

let browser;
async function reader(origin, label, run, javaScriptEnabled = true) {
  flag('release', false);
  flag('started', false);
  const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 1024, height: 720 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), seen = [], log = [];
  page.setDefaultTimeout(10_000);
  const hive = request => new URL(request.url()).pathname === '/hive/';
  // Astro's router also prefetches a link that keeps the focus for 80 ms. Only the report is slow enough for that.
  const prefetch = request => request.resourceType() === 'other' && hive(request);
  const kind = request => (prefetch(request) ? 'prefetch' : request.resourceType()) + ' ' + new URL(request.url()).pathname;
  const ours = request => ['document', 'fetch'].includes(request.resourceType()) || prefetch(request);
  page.on('request', request => { if (ours(request)) log.push(kind(request)); });
  // Only a request that stops while the region is held says that the reader left.
  page.on('requestfailed', request => { if (held && ours(request)) log.push('stopped ' + kind(request)); });
  // Read each reply of the report as the browser gets it, before any script of the page does.
  const session = await context.newCDPSession(page), replies = new Map();
  const text = data => Buffer.from(data ?? '', 'base64').toString();
  session.on('Network.responseReceived', ({ requestId, response, type }) => {
    if (new URL(response.url).pathname !== '/hive/') return;
    const reply = { text: '', state: 'open', type, lost: false, reading: true };
    replies.set(requestId, reply);
    session.send('Network.streamResourceContent', { requestId }).then(({ bufferedData }) => { reply.text = text(bufferedData) + reply.text; }, async () => {
      // The reply ended before the capture started.
      const whole = await session.send('Network.getResponseBody', { requestId }).catch(() => undefined);
      whole ? reply.text = whole.base64Encoded ? text(whole.body) : whole.body : reply.lost = true;
    }).finally(() => { reply.reading = false; });
  });
  session.on('Network.dataReceived', ({ requestId, data }) => { if (replies.has(requestId)) replies.get(requestId).text += text(data); });
  session.on('Network.loadingFinished', ({ requestId }) => { if (replies.has(requestId)) replies.get(requestId).state = 'complete'; });
  session.on('Network.loadingFailed', ({ requestId }) => { if (replies.has(requestId)) replies.get(requestId).state = 'ended early'; });
  await session.send('Network.enable');
  const wanted = step => expected[name][label]?.[seen.length]?.slice(step.length + 3);
  // Astro ends a failed page with the words below and breaks the connection. Chrome gets and shows them
  // only sometimes. Leave them out after the failure, and write in the report that they were there.
  const broken = text => {
    if (native || held || !label.startsWith('fails')) return text;
    const rest = text.replace(/( \/|,) Internal server error(?= \||$)/, '');
    const words = (report.lastWords ??= {})[label] ??= [];
    if (rest !== text && !words.includes(text)) words.push(text);
    return rest;
  };
  const see = async step => seen.push(step + ' → ' + await view(page, wanted(step), broken));
  // Chrome gives no body for a prefetch, and no end if its page has gone. Redweft's router stops
  // reading after the last part, so Chrome can call the same whole reply complete or cancelled.
  const told = ({ type, lost, text, state }) => type === 'Other' ? 'body not read'
    : (lost ? 'not captured' : state === 'ended early' ? broken(parts(text)) : parts(text)) + '; ' + (native && type === 'Fetch' && state !== 'open' ? 'ended' : state);
  // The newest reply that the page itself asked for.
  const hear = async step => seen.push(step + ' → ' + await until(wanted(step), () => {
    const reply = [...replies.values()].filter(({ type }) => type !== 'Other').at(-1);
    return reply ? told(reply) : 'no reply';
  }));
  const link = async text => { await page.getByRole('link', { name: text, exact: true }).focus(); await page.keyboard.press('Enter'); };
  // A page that waits for its region never fires load, so do not wait for it.
  await run({ page, see, hear, link, note: line => seen.push(line), open: path => page.goto(origin + path, { waitUntil: 'commit' }) });
  // Each reply that the page asked for must end, and the driver must have its text.
  const asked = [...replies.values()].filter(({ type }) => type !== 'Other');
  await until(false, () => asked.some(({ state, reading }) => state === 'open' || reading));
  for (const reply of asked) if (reply.reading) reply.lost = true;
  seen.push('all replies → ' + [...replies.values()].map(reply => (reply.type === 'Other' ? 'Prefetch' : reply.type) + ': ' + told(reply)).join(' // '));
  seen.push('history ' + await page.evaluate(() => history.length).catch(() => '?'), 'requests ' + log.join(', '),
    'the server started the region ' + readFileSync(join(work, 'started'), 'utf8').length + ' times');
  for (const reply of replies.values()) if (reply.text.includes('private-')) seen.push('private text in a reply');
  record(label, seen);
  flag('release', true);
  await context.close();
}

// Read the bytes as they arrive. The region is held until the first part has come or 500 ms are over.
async function wire(origin, headers = {}) {
  flag('release', false);
  let before = '', after = '', released = false, ended = 'complete';
  let timer;
  await new Promise((done, fail) => {
    const request = get(origin + '/hive/', { headers, timeout: 20_000 }, reply => {
      before = reply.statusCode + ' ' + reply.headers['content-type'] + '\n';
      reply.setEncoding('utf8');
      reply.on('data', text => { if (released) after += text; else before += text; });
      reply.on('error', () => { ended = 'broken off'; done(); });
      reply.on('end', done);
    });
    request.on('error', fail);
    request.on('timeout', () => request.destroy(new Error('The reply stopped')));
    timer = setTimeout(() => { released = true; flag('release', true); }, 500);
  }).finally(() => clearTimeout(timer));
  return [before.split('\n')[0], 'before the release: ' + parts(before), 'after: ' + parts(after), ended];
}

const release = () => flag('release', true);
// Pictures for a reader of the report. Set HIVE_SHOTS to an existing folder to keep them.
async function shots(origin) {
  if (!process.env.HIVE_SHOTS) return;
  for (const width of [320, 1024]) {
    flag('release', false);
    const page = await browser.newPage({ viewport: { width, height: 420 }, reducedMotion: 'reduce' });
    await page.goto(origin + '/');
    await page.getByLabel('Notes').fill('smoke the hive');
    await page.getByRole('link', { name: 'Hive report' }).click();
    await delay(700);
    await page.screenshot({ path: join(process.env.HIVE_SHOTS, `hives-${name}-${width}.png`) });
    flag('broken', true);
    release();
    await delay(1500);
    await page.screenshot({ path: join(process.env.HIVE_SHOTS, `hives-${name}-failed-${width}.png`) });
    flag('broken', false);
    await page.close();
  }
}

async function inspect(origin) {
  await shots(origin);
  for (const fails of [false, true]) {
    flag('broken', fails);
    const label = fails ? 'fails, ' : '';
    record(label + 'wire, document', await wire(origin, { Accept: 'text/html' }));
    if (native) record(label + 'wire, soft visit', await wire(origin, { Accept: 'text/html', 'Redweft-Stream': '1' }));
    for (const scripts of [true, false]) await reader(origin, label + (scripts ? 'direct' : 'direct, no scripts'), async ({ see, hear, open }) => {
      await open('/hive/');
      await hear('reply, held');
      await see('held');
      release();
      await hear('reply, released');
      await see('released');
    }, scripts);
    await reader(origin, label + 'soft visit, Back and Forward', async ({ page, see, hear, link, open }) => {
      await open('/');
      await page.getByLabel('Notes').fill('smoke the hive');
      await link('Hive report');
      await hear('reply, held');
      await see('held');
      release();
      await hear('reply, released');
      await see('released');
      await page.goBack({ waitUntil: 'commit' });
      await see('Back');
      flag('release', false);
      await page.goForward({ waitUntil: 'commit' }).catch(() => {});
      await hear('Forward, reply, held');
      await see('Forward, held');
      release();
      await hear('Forward, reply, released');
      await see('Forward, released');
    });
    await reader(origin, label + 'leave before the release', async ({ page, see, hear, note, link, open }) => {
      await open('/');
      await page.getByLabel('Notes').fill('smoke the hive');
      await link('Hive report');
      await hear('reply, held');
      await see('held');
      await link('Shed');
      await see('left');
      await watch(page);
      release();
      await delay(1000);
      const views = await page.evaluate(() => window.hiveViews) ?? ['another document'];
      note('views in the second after the release → ' + views.join(' // '));
      await page.goBack({ waitUntil: 'commit' });
      await see('Back');
    });
  }
}

try {
  const { chromium } = require('playwright');
  browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  report.browser = browser.version();
  if (native) {
    cpSync(join(root, 'templates'), join(work, 'templates'), { recursive: true });
    cpSync(join(root, 'public/hive.css'), join(work, 'hive.css'));
    await serve(resolve(binary), [], work, inspect);
  } else {
    for (const entry of ['src', 'public', 'astro.config.mjs']) cpSync(join(root, entry), join(work, entry), { recursive: true });
    cpSync(join(project, 'package.json'), join(work, 'package.json'));
    symlinkSync(join(project, 'node_modules'), join(work, 'node_modules'), 'dir');
    execFileSync(process.execPath, [cli, 'build'], { cwd: work, env, stdio: ['ignore', 2, 2], timeout: 180_000 });
    await serve(process.execPath, ['dist/server/entry.mjs'], work, inspect);
  }
} finally {
  await browser?.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(JSON.stringify(report, null, 2));
assert.deepEqual(Object.keys(report.cases), Object.keys(expected[name]), 'The list of cases differs');
assert.equal(wrong.length, 0, wrong.join('\n'));
