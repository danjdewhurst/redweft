import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { contrast, flat, keyboard, tree, words } from '../../astro/accessibility.mjs';
import { build, nextServer, run, serve } from '../servers.mjs';
import { damages } from './damages.mjs';

const [studies, desk, damage] = process.argv.slice(2);
if (!desk || process.argv.length > 5 || damage !== undefined && !Object.hasOwn(damages, damage)) {
  console.error('usage  node accessibility/compare.mjs PATH_TO_NATIVE_BUILD PATH_TO_DESK [' + Object.keys(damages).join(' | ') + ']');
  process.exit(2);
}
const root = import.meta.dirname, experiment = join(root, '..');
const report = { version: 1, node: process.versions.node, pages: {}, visits: {} };
const found = { redweft: {}, next: {} };
let browser, work;

const withoutValues = nodes => nodes.map(node => typeof node === 'string' ? node : { ...node, inner: node.role === 'textbox' ? [] : withoutValues(node.inner) });
// What a person without sight or without a mouse gets from one page. Return each problem as text, so
// that one page cannot hide the problems of another.
// `visited` says that the focus was in the page before, so Tab can start in the middle.
async function audit(page, { pending = false, visited = false } = {}) {
  const problems = [];
  const facts = await page.evaluate(() => ({
    lang: document.documentElement.lang, title: document.title,
    wide: document.documentElement.scrollWidth > innerWidth,
    pinned: /user-scalable\s*=\s*no|maximum-scale/.test(document.querySelector('meta[name=viewport]')?.content ?? ''),
  }));
  if (facts.lang !== 'en') problems.push('no language');
  if (!facts.title) problems.push('no title');
  if (facts.wide) problems.push('scrolls sideways');
  if (facts.pinned) problems.push('stops zoom');

  // The announcer of the Next.js router is not part of the page. Each other alert is.
  const announcer = hide => page.evaluate(hide => document.querySelector('next-route-announcer')?.toggleAttribute('hidden', hide), hide);
  await announcer(true);
  const nodes = await tree(page, true);
  await announcer(false);
  const all = flat(nodes), named = role => all.filter(node => node.role === role);
  for (const landmark of ['banner', 'main']) if (named(landmark).length !== 1) problems.push(`${named(landmark).length} ${landmark} landmarks`);
  const levels = named('heading').map(({ level }) => level);
  if (levels[0] !== 1 || levels.filter(level => level === 1).length !== 1) problems.push('headings ' + levels);
  levels.forEach((level, i) => { if (i && level > levels[i - 1] + 1) problems.push('headings skip a level ' + levels); });
  for (const { role, name } of all) {
    if (['link', 'image', 'heading', 'button', 'textbox'].includes(role) && !name.trim()) problems.push(role + ' without a name');
  }
  // All text that a person can see in the page must also be in the tree. CSS may change its case.
  // The value of a field is in the tree, but it is not text of the page.
  const squeeze = text => text.replace(/\s+/g, '').toLowerCase();
  const spoken = words(withoutValues(named('main')[0]?.inner ?? []));
  if (squeeze(spoken) !== squeeze(await page.locator('main').innerText())) problems.push('text differs from the tree');
  const text = await contrast(page);
  for (const low of text.low) problems.push('contrast ' + low);

  const result = { title: facts.title, lowest: text.lowest, nodes, problems };
  // Tab would leave the form while the reply is open. The form comparison checks the focus in that state.
  if (pending) return result;
  let stops = [];
  try { stops = await keyboard(page, 'Keyboard', visited); } catch (error) {
    if (error.code !== 'ERR_ASSERTION') throw error;
    problems.push(error.message);
  }
  for (const stop of stops) {
    if (!stop.ring) problems.push('no focus ring on ' + (stop.name || stop.tag));
    if (!stop.area || !stop.seen) problems.push('focus is not visible on ' + (stop.name || stop.tag));
  }
  const controls = await page.locator('a[href], button, input:not([type=hidden])').count();
  if (stops.length !== controls) problems.push(`Tab reaches ${stops.length} of ${controls} controls`);
  return { ...result, stops: stops.map(({ tag, name }) => [tag, name]) };
}

async function open(origin, width, javaScriptEnabled) {
  const page = await browser.newPage({ baseURL: origin, javaScriptEnabled, viewport: { width, height: width === 320 ? 640 : 800 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15_000);
  return page;
}
const places = [320, 1280].flatMap(width => [true, false].map(scripts => ({ width, scripts, label: `${width}, scripts ${scripts ? 'on' : 'off'}` })));
function recorder(name, label) {
  return async (page, state, options) => {
    if (name === 'redweft' && damage) await page.evaluate(damages[damage].change);
    found[name][`${state}, ${label}`] = await audit(page, options);
    if (process.env.STUDIES_CAPTURE_DIR) await page.screenshot({ fullPage: true, path: join(process.env.STUDIES_CAPTURE_DIR, `${state}-${label}-${name}.png`.replaceAll(/[ ,]+/g, '-')) });
  };
}

// Where a reader arrives after a link. Without scripts the browser loads a document and starts at its top.
const plain = { document: 'new', focus: 'body', name: '', announced: '', tab: 'input' };
const arrival = {
  redweft: { document: 'kept', focus: 'main', name: 'Tidal studies', announced: '', tab: 'Flood tide →' },
  next: { document: 'kept', focus: 'body', name: '', announced: '', tab: 'Flood tide →' },
};
// A content site. Read each page directly. Then follow a link, and see where the reader arrives.
async function content(name, origin) {
  for (const { width, scripts, label } of places) {
    const page = await open(origin, width, scripts), record = recorder(name, label);
    for (const [state, path] of [['list', '/prints/'], ['ebb', '/prints/ebb/'], ['flood', '/prints/flood/']]) {
      assert.equal((await page.goto(path)).status(), 200);
      await page.waitForLoadState('networkidle');
      await record(page, state);
    }
    await page.goto('/prints/');
    await page.waitForLoadState('networkidle');
    if (name === 'next' && scripts) await page.locator('input[data-client-dom]').waitFor();
    await page.evaluate(() => { window.opened = true; });
    await page.getByRole('link', { name: 'Ebb tide' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Ebb tide', level: 1 }).waitFor();
    await page.waitForTimeout(300);
    (report.visits[name] ??= {})[label] = await page.evaluate(() => {
      const at = document.activeElement;
      return {
        document: window.opened ? 'kept' : 'new', focus: at.localName, name: at.getAttribute('aria-label') ?? '',
        announced: document.querySelector('next-route-announcer')?.shadowRoot?.textContent ?? '',
      };
    });
    // Tab must go on inside the new page or from its start, and not from the end.
    await page.keyboard.press('Tab');
    report.visits[name][label].tab = await page.evaluate(() => document.activeElement.textContent.trim() || document.activeElement.localName);
    assert.deepEqual(report.visits[name][label], scripts ? arrival[name] : plain, `${name}, ${label}, after a link`);
    await record(page, 'ebb after a visit', { visited: true });
    await page.close();
  }
}

// A stateful application. Look at the form at rest, while it saves, and after each kind of answer.
async function stateful(name, origin) {
  for (const { width, scripts, label } of places) {
    const page = await open(origin, width, scripts), record = recorder(name, label);
    const ready = async target => {
      await target.goto('/');
      if (name === 'next' && scripts) await target.locator('form[data-ready]').waitFor();
      await target.waitForLoadState('networkidle');
    };
    const save = async (target, title) => {
      await target.locator('#title').fill(title);
      await target.getByRole('button', { name: 'Save title' }).click();
    };
    const settled = (target, text) => target.getByText(text, { exact: true }).waitFor();
    await ready(page);
    await record(page, 'form');
    const late = await open(origin, width, scripts);
    await ready(late);

    await save(page, ' ');
    await settled(page, 'Use 1 to 160 UTF-8 bytes after trimming spaces.');
    await record(page, 'refused title', { visited: true });

    const title = `Check the lamp at ${width} ${scripts ? 'with' : 'without'} scripts`;
    if (scripts) {
      let held;
      const arrived = new Promise(resolve => { held = resolve; });
      await page.route(origin + '/', route => route.request().method() === 'POST' ? held(route) : route.continue());
      // This wait has a limit. Without a request the run fails.
      await Promise.all([page.waitForRequest(request => request.method() === 'POST' && request.url() === origin + '/'), save(page, title)]);
      const route = await arrived;
      await settled(page, 'Saving…');
      await record(page, 'saving', { pending: true });
      await route.continue();
    } else await save(page, title);
    await settled(page, 'Title saved.');
    await record(page, 'saved title', { visited: true });

    await save(late, 'An old draft');
    await settled(late, 'Another editor changed the title. Copy your draft before you review the saved title.');
    await record(late, 'conflict', { visited: true });
    await late.close();
    await page.goto('/issues/');
    await page.waitForLoadState('networkidle');
    await record(page, 'issues');
    await page.close();
  }
}

// The two Next.js applications need one build each.
function project(name, source, settings) {
  const folder = join(work, name);
  cpSync(source, folder, { recursive: true });
  if (settings) writeFileSync(join(folder, 'next.config.mjs'), 'export default ' + JSON.stringify(settings));
  build(folder, 'production');
  return folder;
}
async function main() {
  const require = createRequire(import.meta.url), { engines, dependencies } = require('../package.json');
  report.next = dependencies.next;
  assert.equal(process.versions.node, engines.node);
  work = mkdtempSync(join(experiment, '.run-'));
  for (const [pkg, pin] of Object.entries(dependencies)) assert.equal(require(pkg + '/package.json').version, pin, pkg);
  Object.assign(process.env, { NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2', FORM_ROLE: 'editor' });
  const { chromium } = await import('playwright');
  browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  report.chrome = browser.version();
  const files = { redweft: join(work, 'redweft.sqlite'), next: join(work, 'next.sqlite') };
  await serve(join(resolve(studies), 'production-studies'), ['serve'], resolve(studies), origin => content('redweft', origin));
  run(resolve(desk), ['seed', files.redweft], work);
  await serve(resolve(desk), ['serve', files.redweft, 'editor'], join(experiment, 'forms'), origin => stateful('redweft', origin));
  if (damage) {
    // The audit must name this damage, and nothing else.
    const problems = [...new Set(Object.values(found.redweft).flatMap(page => page.problems))];
    console.log(JSON.stringify({ version: 1, damage, problems }, null, 1));
    return problems.length && problems.every(problem => damages[damage].problem.test(problem)) ? 1 : 3;
  }
  await nextServer(project('catalogue', join(experiment, 'catalogue')), 'production', '', origin => content('next', origin));
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(files.next);
  db.exec("CREATE TABLE issues(id INTEGER PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL); INSERT INTO issues VALUES (1, 'Fix keyboard navigation', 'open'), (2, 'Update the handbook', 'closed')");
  db.close();
  const settings = { cacheComponents: false, devIndicators: false, trailingSlash: true, experimental: { cpus: 2 } };
  const forms = join(work, 'forms');
  cpSync(join(experiment, 'forms/app'), join(forms, 'app'), { recursive: true });
  await nextServer(project('desk', forms, settings), 'production', files.next, origin => stateful('next', origin));

  const wrong = [];
  assert.deepEqual(Object.keys(found.redweft), Object.keys(found.next));
  for (const [label, redweft] of Object.entries(found.redweft)) {
    const next = found.next[label];
    report.pages[label] = { redweft: redweft.problems, next: next.problems, contrast: [redweft.lowest, next.lowest] };
    for (const key of ['title', 'nodes', 'stops']) {
      try { assert.deepEqual(redweft[key], next[key]); } catch (error) { wrong.push(`${label}, ${key}: ${error.message}`); }
    }
    for (const [name, { problems }] of Object.entries({ redweft, next })) if (problems.length) wrong.push(`${label}, ${name}: ${problems}`);
  }
  console.log(JSON.stringify(report, null, 1));
  assert.equal(wrong.length, 0, wrong.join('\n'));
  return 0;
}

// With a damage, exit 1 says that the audit named it. Each other failure is then 3.
try {
  let code;
  try { code = await main(); } finally {
    await browser?.close();
    if (work) rmSync(work, { recursive: true, force: true });
  }
  process.exitCode = code;
} catch (error) {
  console.error(error);
  process.exitCode = damage ? 3 : 1;
}
