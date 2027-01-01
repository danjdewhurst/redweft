import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { reference } from '../../endpoints/project.mjs';
import { expected } from './expected.mjs';

const [name, binary] = process.argv.slice(2), native = name === 'redweft';
if (!Object.hasOwn(expected, name) || process.argv.length !== (native ? 4 : 3)) {
  console.error('usage  node experiments/next/pages-router/compare.mjs next | redweft PATH_TO_SERVER');
  process.exit(2);
}
const root = import.meta.dirname;
// Redweft uses only the browser driver of this installation.
const { project, require, env, cli, serve } = reference('next', native ? resolve(binary) : '');
// Next.js finds its packages from a folder inside the project.
const folder = () => mkdtempSync(join(native ? tmpdir() : project, '.fern-'));
const report = { version: 1, name, node: process.versions.node, cases: {} };
const wrong = [], folders = [];
// Also after an interruption. The server helper stops its server in the same way.
process.on('exit', () => { for (const work of folders) rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(1));
function record(label, found) {
  report.cases[label] = found;
  try { assert.deepEqual(found, expected[name][label], label); } catch (error) { wrong.push(error.message); }
}

const i18n = { locales: ['en', 'fr'], defaultLocale: 'en' };
// Copy the site into a new folder and build it. Return the folder and the errors of the build.
function build(options = {}, change = () => {}, settings = {}) {
  const work = folder();
  folders.push(work);
  cpSync(join(root, 'source'), work, { recursive: true });
  if (native) { for (const entry of ['templates', 'shallow.js']) cpSync(join(root, entry), join(work, entry), { recursive: true }); return { work }; }
  writeFileSync(join(work, 'package.json'), '{ "private": true }\n');
  writeFileSync(join(work, 'next.config.mjs'), `export default ${JSON.stringify({ trailingSlash: true, ...options })};\n`);
  change(work);
  const run = spawnSync(process.execPath, [cli, 'build'], { cwd: work, env: { ...env, ...settings }, encoding: 'utf8', timeout: 180_000 });
  assert.ifError(run.error);
  const text = stripVTControlCharacters(run.stdout + run.stderr).replaceAll(work, '.');
  console.error(text);
  const lines = text.split('\n').map(line => line.trim()).filter(line => /^(Error|⨯|⚠)|cannot be used|not support|conflict|duplicate|adapter_/i.test(line));
  return { work, told: ['exit ' + run.status, ...new Set(lines)] };
}

// Which data functions ran since the last call? A refresh in the background also counts.
const told = new Map();
const fresher = work => readFileSync(join(work, 'runs'), 'utf8').split('\n').slice(told.get(work) ?? 0, -1);
async function runs(work) {
  await delay(200);
  const lines = fresher(work);
  told.set(work, (told.get(work) ?? 0) + lines.length);
  return lines.length ? ' | ran ' + lines.join(', ') : '';
}
function edit(work, from, to) {
  const path = join(work, 'house.json'), text = readFileSync(path, 'utf8');
  assert(text.includes(from), from);
  writeFileSync(path, text.replace(from, to));
}

// One request without a browser. Show what a client or a shared cache can use.
const heading = text => text.match(/<h1[^>]*>(.*?)<\/h1>/s)?.[1].replaceAll('<!-- -->', '').replaceAll('&#x27;', "'").replaceAll('&#39;', "'");
function ask(origin, path, { method = 'GET', headers = {} } = {}) {
  return new Promise((done, fail) => {
    const sent = request(origin + path, { method, headers: { ...method === 'POST' ? { Origin: origin } : {}, ...headers }, timeout: 15_000 }, reply => {
      let text = '';
      reply.setEncoding('utf8');
      reply.on('data', part => { text += part; });
      reply.on('error', fail);
      reply.on('end', () => {
        const { location, allow, 'content-type': type = 'no type', 'cache-control': cache = 'no policy' } = reply.headers;
        const shown = heading(text) ?? (text.length < 60 ? text : 'no heading');
        const lang = text.match(/<html[^>]* lang="([^"]+)"/)?.[1];
        // The marker of the document that made this page.
        const house = text.match(/<html[^>]* data-house="([^"]+)"/)?.[1];
        done([reply.statusCode + (location ? ' to ' + location.replace(origin, '') : ''), type.split(';')[0], ...lang ? ['lang ' + lang] : [], ...house ? ['house ' + house] : [], ...allow ? ['Allow ' + allow] : [], shown || 'no body', cache,
          ...text.includes('private-') ? ['private text'] : []].join(' | '));
      });
    });
    sent.on('error', fail);
    sent.on('timeout', () => sent.destroy(new Error('No reply for ' + path)));
    sent.end();
  });
}

// Start a fresh copy of the built site, so that no case sees pages from another one.
async function fresh(built, check) {
  const work = folder();
  folders.push(work);
  cpSync(built, work, { recursive: true });
  writeFileSync(join(work, 'runs'), '');
  const args = native ? [] : [cli, 'start', '-H', '127.0.0.1', '-p', '0'];
  await serve(native ? resolve(binary) : process.execPath, args, work, origin => check(origin, work));
}

async function direct(origin, work) {
  const found = {};
  const list = ['/', '/beds/north/', '/beds/north', '/beds/west/', '/ferns/royal/', '/walks/pond/', '/walks/none/', '/log/2027/01/', '/log/', '/shelf/', '/shelf/a/b/',
    '/visit/?day=friday', '/visit/?day=monday', '/visit/?day=never', '/broken/', '/missing/', '/api/ferns/royal/', '/api/ferns/none/'];
  for (const path of list) found['GET ' + path] = await ask(origin, path) + await runs(work);
  for (const path of ['/', '/visit/?day=friday', '/api/ferns/royal/']) for (const method of ['HEAD', 'POST']) found[method + ' ' + path] = await ask(origin, path, { method }) + await runs(work);
  found['GET /ferns/hart/, first'] = await ask(origin, '/ferns/hart/') + await runs(work);
  found['GET /ferns/hart/, second'] = await ask(origin, '/ferns/hart/') + await runs(work);
  found['GET /ferns/lady/, search engine'] = await ask(origin, '/ferns/lady/', { headers: { 'User-Agent': 'Googlebot' } }) + await runs(work);
  const many = await Promise.all(Array.from({ length: 10 }, () => ask(origin, '/walks/wall/')));
  found['GET /walks/wall/, 10 at once'] = [...new Set(many)].join(' // ') + await runs(work);
  record('direct requests', found);
}

async function lifetime(origin, work) {
  const found = {};
  // A search engine gets the page itself. Another client gets the loading page first.
  const read = path => ask(origin, path, { headers: { 'User-Agent': 'Googlebot' } });
  const see = async (label, path) => { found[label] = await read(path) + await runs(work); };
  // Hold the data function. A reader who gets a page now does not wait for it.
  const held = async (label, path) => {
    writeFileSync(join(work, 'hold'), '');
    rmSync(join(work, 'started'), { force: true });
    const readers = { [label]: read(path) }, late = [];
    await Promise.race([readers[label], delay(1500)]);
    // The second reader comes only after the run began.
    for (let i = 0; i < 100 && !existsSync(join(work, 'started')); i++) await delay(50);
    if (!existsSync(join(work, 'started'))) found[label + ', start'] = 'no run began';
    readers[label + ', second reader'] = read(path);
    for (const [key, reply] of Object.entries(readers)) {
      const now = await Promise.race([reply, delay(1500)]);
      if (now) found[key] = now + ' | during the run'; else late.push([key, reply]);
    }
    if (fresher(work).length) found[label] += ' | the run was not held';
    rmSync(join(work, 'hold'));
    for (const [key, reply] of late) found[key] = await reply + ' | after the run';
    for (let i = 0; i < 50 && !fresher(work).length; i++) await delay(100);
    found[label + ', runs'] = (await runs(work)).slice(3) || 'no run';
  };
  await see('built', '/ferns/royal/');
  edit(work, 'Royal fern', 'Crown fern');
  await see('edited, still fresh', '/ferns/royal/');
  await delay(2200);
  await held('edited, old', '/ferns/royal/');
  await see('edited, next', '/ferns/royal/');
  edit(work, 'Crown fern', 'closed');
  await delay(2200);
  await held('the data fails, old', '/ferns/royal/');
  await see('the data fails, next', '/ferns/royal/');
  edit(work, 'closed', 'Regal fern');
  await delay(3200);
  await held('repaired, old', '/ferns/royal/');
  await see('repaired, next', '/ferns/royal/');
  await see('no such fern', '/ferns/ostrich/');
  edit(work, '"royal"', '"ostrich": "Ostrich fern", "royal"');
  await delay(2200);
  await held('fern added, old', '/ferns/ostrich/');
  await see('fern added, next', '/ferns/ostrich/');
  await see('walk, first', '/walks/pond/');
  edit(work, 'Pond walk', 'Lake walk');
  await see('walk, edited', '/walks/pond/');
  found['refresh without the key'] = await ask(origin, '/api/refresh/', { method: 'POST' }) + await runs(work);
  await see('walk, not refreshed', '/walks/pond/');
  found['refresh with the key'] = await ask(origin, '/api/refresh/', { method: 'POST', headers: { 'X-House-Key': 'test-key' } }) + await runs(work);
  await see('walk, refreshed', '/walks/pond/');
  record('page lifetime', found);
}

let browser;
const sketch = () => {
  const at = document.activeElement;
  return [location.pathname + location.search, document.querySelector('h1')?.textContent ?? 'no heading', ...document.querySelector('main p') ? [document.querySelector('main p').textContent] : [],
    'house ' + document.documentElement.dataset.house, 'title ' + (document.title || 'none'), 'notes ' + (document.querySelector('header input')?.value || 'empty'), 'focus ' + (at.localName === 'a' ? at.textContent : at.localName),
    window.fernDocument ? 'same document' : 'new document', ...document.documentElement.innerHTML.includes('private-') ? ['private text'] : []].join(' | ');
};
async function visitor(origin, work, label, run, javaScriptEnabled = true) {
  const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 1024, height: 720 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), found = {}, log = [];
  page.setDefaultTimeout(10_000);
  page.on('request', request => {
    if (['document', 'fetch', 'xhr'].includes(request.resourceType())) log.push((request.resourceType() === 'document' ? 'document ' : 'fetch ') + decodeURI(request.url().replace(origin, '')).replace(/_next\/data\/[^/]+/, '_next/data/BUILD').replace(/_rsc=\w+/, '_rsc'));
  });
  await runs(work);
  const see = async title => {
    const wanted = expected[name][label]?.[title];
    if (!wanted) await delay(800);
    await page.waitForLoadState('networkidle');
    let now = await page.evaluate(sketch);
    for (let i = 0; i < 30 && wanted && !wanted.startsWith(now); i++) { await delay(100); now = await page.evaluate(sketch); }
    found[title] = now + ' | ' + (log.splice(0).join(', ') || 'no request') + await runs(work);
  };
  const link = async text => { await page.getByRole('link', { name: text, exact: true }).focus(); await page.keyboard.press('Enter'); await delay(150); };
  const open = async path => {
    await page.goto(origin + path);
    await page.evaluate(() => { window.fernDocument = true; });
    await page.getByLabel('Notes').fill('mist at noon');
  };
  await run({ page, see, link, open, note: (title, value) => { found[title] = value; } });
  record(label, found);
  await context.close();
}

// Pictures of a visit. Set FERN_SHOTS to an existing folder to keep them.
async function shots(origin) {
  for (const width of [320, 1024]) {
    const page = await browser.newPage({ viewport: { width, height: 420 }, reducedMotion: 'reduce' });
    await page.goto(origin + '/');
    await page.getByLabel('Notes').fill('mist at noon');
    await page.getByRole('link', { name: 'Retired fern' }).click();
    await page.getByRole('heading', { name: 'No such plant' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'The page is too wide');
    await page.screenshot({ path: join(process.env.FERN_SHOTS, `ferns-${name}-${width}.png`) });
    await page.close();
  }
}

async function visits(origin, work) {
  await visitor(origin, work, 'visits', async ({ page, see, link, open }) => {
    await open('/');
    await see('start');
    await link('Royal fern');
    await see('Royal fern');
    await page.goBack();
    await see('Back');
    // By now the page is older than its two seconds.
    await delay(2200);
    await page.goForward();
    await see('Forward');
    await link('North bed');
    await see('North bed');
    await link('Visit');
    await see('Visit');
    await link('Sunday, shallow');
    await see('Sunday, shallow');
    await page.goBack();
    await see('Back from Sunday, shallow');
    await link('Sunday');
    await see('Sunday');
    await link('Visit');
    await see('Visit, second time');
    await link('Sunday, shallow');
    await link('North bed');
    await see('North bed from a shallow address');
    await page.reload();
    await see('reload');
  });
  await visitor(origin, work, 'page that is not built, link', async ({ page, see, link, open, note }) => {
    await open('/');
    await page.evaluate(() => {
      const seen = window.fernViews = [];
      const note = () => { const now = document.querySelector('h1')?.textContent ?? 'none'; if (now !== seen.at(-1)) seen.push(now); };
      note();
      new MutationObserver(note).observe(document, { subtree: true, childList: true, characterData: true });
    });
    await link("Hart's tongue");
    await see('link');
    note('headings on the way', (await page.evaluate(() => window.fernViews ?? ['new document'])).join(' // '));
  });
  await visitor(origin, work, 'page that is not built, direct', async ({ page, see }) => {
    await page.goto(origin + '/ferns/lady/');
    await see('open');
  });
  await visitor(origin, work, 'missing page, link', async ({ page, see, link, open }) => {
    await open('/');
    await link('Retired fern');
    await see('link');
    await page.goBack();
    await see('Back');
  });
  await visitor(origin, work, 'broken page, link', async ({ page, see, link, open }) => {
    await open('/');
    await link('Broken page');
    await see('link');
    await page.goBack();
    await see('Back');
  });
}
// A new server, because the visits above made each fern.
const silent = (origin, work) => visitor(origin, work, 'page that is not built, no scripts', async ({ page, see }) => {
  await page.goto(origin + '/ferns/lady/');
  await see('open');
}, false);

const write = (work, path, text) => { cpSync(join(root, 'extra'), work, { recursive: true }); if (path) writeFileSync(join(work, path), text); };
async function onlyNext() {
  // The pages of both routers in one build.
  const both = build({}, work => write(work));
  record('both routers, build', both.told);
  await fresh(both.work, async (origin, work) => {
    const found = {};
    for (const path of ['/', '/map/', '/beds/north/', '/beds/west/', '/missing/', '/broken/']) found['GET ' + path] = await ask(origin, path) + await runs(work);
    record('both routers, direct requests', found);
    await visitor(origin, work, 'both routers, visits', async ({ page, see, link }) => {
      await page.goto(origin + '/map/');
      await page.evaluate(() => { window.fernDocument = true; });
      await page.getByLabel('Notes').fill('mist at noon');
      await see('map');
      await link('North bed');
      await see('North bed');
      await page.goBack();
      await see('Back');
    });
  });
  record('same path in both routers, build', build({}, work => { write(work); cpSync(join(work, 'app/map'), join(work, 'app/visit'), { recursive: true }); }).told);
  const twice = build({}, work => {
    writeFileSync(join(work, 'pages/beds.jsx'), 'export default () => <h1>Beds from beds.jsx</h1>;\n');
    writeFileSync(join(work, 'pages/beds/index.jsx'), 'export default () => <h1>Beds from beds/index.jsx</h1>;\n');
  });
  record('two pages with one path, build', twice.told);
  await fresh(twice.work, async origin => record('two pages with one path, direct request', { 'GET /beds/': await ask(origin, '/beds/') }));
  record('two parameter names, build', build({}, work => cpSync(join(work, 'pages/beds/[bed].jsx'), join(work, 'pages/beds/[row].jsx'))).told);

  // Redweft's optional adapter, with the unchanged source.
  record('Redweft adapter, build', build({}, undefined, { NEXT_ADAPTER_PATH: join(project, 'adapter/next.mjs') }).told);

  const bed = "{ params: { bed: 'south' } }";
  const locales = build({ i18n }, work => {
    const path = join(work, 'pages/beds/[bed].jsx'), text = readFileSync(path, 'utf8');
    assert(text.includes(bed));
    writeFileSync(path, text.replace(bed, bed + ", { params: { bed: 'south' }, locale: 'fr' }"));
  });
  record('locales, build', locales.told);
  await fresh(locales.work, async (origin, work) => {
    const found = {};
    for (const [path, headers] of [['/', {}], ['/', { 'Accept-Language': 'fr' }], ['/', { 'Accept-Language': 'fr', Cookie: 'NEXT_LOCALE=en' }], ['/', { Cookie: 'NEXT_LOCALE=fr' }], ['/beds/north/', { 'Accept-Language': 'fr' }],
      ['/fr/', {}], ['/en/', {}], ['/fr/beds/north/', {}], ['/fr/beds/south/', {}], ['/fr/ferns/royal/', {}], ['/fr/walks/pond/', {}], ['/fr/visit/?day=friday', {}], ['/fr/missing/', {}], ['/fr/api/ferns/royal/', {}], ['/de/', {}]]) {
      found[`GET ${path}${Object.entries(headers).map(([key, value]) => ` (${key}: ${value})`).join('')}`] = await ask(origin, path, { headers }) + await runs(work);
    }
    record('locales, direct requests', found);
  });

  // Take away one unsupported feature after the other until the export works.
  const output = 'export', without = (...paths) => work => { for (const path of paths) rmSync(join(work, 'pages', path), { recursive: true }); };
  const waits = ['ferns', 'walks'], server = ['visit.jsx', 'broken.jsx', 'log', 'shelf'];
  record('export, all pages', build({ output }).told);
  // Next.js names the first page that fails. Its workers decide which one that is.
  record('export, without revalidate and fallback', build({ output }, without(...waits)).told.map(line => line.replace(/page "?\/(broken|visit|log|shelf)[^\s":]*"?/, 'page PAGE')));
  const files = work => readdirSync(join(work, 'out'), { recursive: true }).filter(file => /\.html$|^api/.test(file)).sort();
  for (const [label, ...gone] of [['export, also without getServerSideProps', ...waits, ...server], ['export, also without API routes', ...waits, ...server, 'api']]) {
    const site = build({ output }, without(...gone));
    record(label, site.told);
    record(label + ', files', files(site.work));
  }
  record('export, with locales', build({ output, i18n }, without(...waits, ...server, 'api')).told);
}

try {
  const { chromium } = require('playwright');
  browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  report.browser = browser.version();
  const built = build();
  if (!native) record('build', built.told);
  for (const check of [...process.env.FERN_SHOTS ? [shots] : [], direct, lifetime, visits, silent]) await fresh(built.work, check);
  if (!native) await onlyNext();
} finally {
  await browser?.close();
}
console.log(JSON.stringify(report, null, 2));
assert.deepEqual(Object.keys(report.cases), Object.keys(expected[name]), 'The list of cases differs');
assert.equal(wrong.length, 0, wrong.join('\n'));
