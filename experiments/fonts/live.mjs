import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { rendered, serve } from './visit.mjs';

// Serve Tide FM from a development and a production server, and visit both
// pages without a new document. Each framework runs its own server.
const root = import.meta.dirname, inputs = ['latin', 'latin-ext', 'dial', 'dial-italic'];
const targets = {
  shared: { binary: true }, split: { binary: true },
  next: { version: '16.5.3' }, 'next-cache': { version: '16.5.3' },
  baseline: { version: '7.3.3' }, upgrade: { version: '7.5.5' },
};
const [only, mode] = process.argv.slice(2);
if (process.argv.length > 4 || (only && only !== 'all' && !targets[only]) || ![undefined, 'dev', 'start'].includes(mode)) {
  console.error(`usage  node experiments/fonts/live.mjs [${Object.keys(targets).join('|')}|all] [dev|start]`);
  process.exit(2);
}
assert.equal(process.versions.node, '26.15.1');
const pages = { '/': 'On air', '/notes/': 'Chœur du port' };
const needed = { '/': ['dial', 'dial-italic', 'latin'], '/notes/': ['latin', 'latin-ext'] };
const faces = { '/': ['Inter-Regular', 'TideDial-Regular', 'TideDial-BoldItalic'], '/notes/': ['Inter-Regular'] };

function edit(path, changes) {
  let text = readFileSync(path, 'utf8');
  for (const [from, to] of changes) {
    assert(text.includes(from), path + ' has no ' + from);
    text = text.replaceAll(from, to);
  }
  writeFileSync(path, text);
}

// The static templates use ordinary links. Add each framework's own client navigation.
// Each project is inside the folder of its pin and finds the packages there.
function project(name, work, folder) {
  for (const file of ['shows.json', 'inter.json', 'station.css', ...inputs.map(input => input + '.woff2')]) {
    cpSync(join(root, 'assets', file), join(work, 'assets', file));
  }
  const licence = join(root, '../../site/public/inter-license.txt');
  if (targets[name].binary) return copyFileSync(licence, join(work, 'inter-license.txt'));
  const next = name.startsWith('next');
  // Copy only fixture inputs. Leave any local environment files behind.
  const engine = next ? 'next' : 'astro';
  for (const file of [engine + '.config.mjs', ...(next ? ['app/layout.jsx', 'app/page.jsx', 'app/notes/page.jsx'] : ['src/Layout.astro', 'src/pages/index.astro', 'src/pages/notes.astro'])]) {
    cpSync(join(root, engine, file), join(work, file));
  }
  mkdirSync(join(work, 'public'));
  copyFileSync(licence, join(work, 'public/inter-license.txt'));
  if (next) {
    edit(join(work, 'next.config.mjs'), [["  output: 'export',\n", ''], ...(name === 'next-cache' ? [['cacheComponents: false', 'cacheComponents: true']] : [])]);
    for (const [file, link] of [['app/page.jsx', '<a href="/notes/">Show notes</a>'], ['app/notes/page.jsx', '<a href="/">Schedule</a>']]) {
      edit(join(work, file), [[link, link.replace('<a', '<Link').replace('</a>', '</Link>')]]);
      writeFileSync(join(work, file), "import Link from 'next/link';\n" + readFileSync(join(work, file), 'utf8'));
    }
  } else {
    edit(join(work, 'src/Layout.astro'), [["import { Font } from 'astro:assets';", "import { Font } from 'astro:assets';\nimport { ClientRouter } from 'astro:transitions';"], ['  </head>', '    <ClientRouter />\n  </head>']]);
    edit(join(work, 'astro.config.mjs'), [['export default defineConfig({', "export default defineConfig({\n  trailingSlash: 'always', devToolbar: { enabled: false },"]]);
    copyFileSync(join(folder, 'package.json'), join(work, 'package.json'));
  }
}

// Google's stylesheet for `next/font/google`, with both files on loopback.
async function provider(work, run) {
  const { subsets } = JSON.parse(readFileSync(join(work, 'assets/inter.json')));
  await serve((req, res) => {
    const subset = subsets.find(({ name }) => req.url === '/' + name + '.woff2');
    if (!subset) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'font/woff2' }).end(readFileSync(join(work, 'assets', subset.name + '.woff2')));
  }, async origin => {
    const css = subsets.map(({ name, first, last }) => `/* ${name} */
@font-face {
  font-family: 'Inter'; font-weight: 100 900; font-style: normal; font-display: swap;
  src: url(${origin}/${name}.woff2) format('woff2'); unicode-range: U+${first.toString(16)}-${last.toString(16)};
}`).join('\n');
    const mock = join(work, 'provider.cjs');
    writeFileSync(mock, 'module.exports = ' + JSON.stringify({ 'https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap': css }));
    await run({ NEXT_FONT_GOOGLE_MOCKED_RESPONSES: mock });
  });
}

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise(done => server.close(done));
  return port;
}

async function running([program, ...args], options, check) {
  const child = spawn(program, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '', ended = false;
  const exited = new Promise(done => {
    child.once('exit', done);
    child.once('error', error => { log += error.message; done(); });
  }).then(() => { ended = true; });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log += chunk; });
  try {
    let origin;
    for (let i = 0; i < 1200 && !origin; i++) {
      if (ended) break;
      origin = log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (origin && program === process.execPath && !await fetch(origin + '/').then(reply => reply.ok, () => false)) origin = undefined;
      if (!origin) await new Promise(done => setTimeout(done, 50));
    }
    assert(origin, 'The server did not start:\n' + log);
    return await check(origin);
  } catch (error) {
    error.message += '\n' + log.slice(-1500);
    throw error;
  } finally {
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 8000);
    await exited;
    clearTimeout(timer);
  }
}

// Name a font by its bytes. A development address does not show the input.
function named(work, bytes) {
  const input = inputs.find(name => readFileSync(join(work, 'assets', name + '.woff2')).equals(bytes));
  const old = inputs.find(name => readFileSync(join(root, 'assets', name + '.woff2')).equals(bytes));
  return input ?? (old ? 'old ' + old : 'other');
}
// Name the address of a preload link.
function namer(work) {
  const known = new Map();
  const name = async (origin, path) => {
    if (!known.has(path)) {
      const reply = await fetch(new URL(path, origin));
      const bytes = Buffer.from(await reply.arrayBuffer());
      known.set(path, reply.ok ? named(work, bytes) : 'missing');
    }
    return known.get(path);
  };
  return Object.assign(name, { bytes: bytes => named(work, bytes) });
}

// Do not route these requests. Routing disables the HTTP cache of Chrome.
// Name each font by the bytes that the browser got. Chrome does not show the
// bytes of a font from its cache, so keep the download from the same address.
const downloads = new WeakMap();
async function watch(page, name) {
  const context = page.context(), session = await context.newCDPSession(page), requests = new Map();
  if (!downloads.has(context)) downloads.set(context, new Map());
  const saved = downloads.get(context);
  let last = Date.now();
  await session.send('Network.enable');
  session.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (!/\.woff2(\?|$)/.test(request.url)) return;
    requests.set(requestId, { url: request.url, from: 'network' });
    last = Date.now();
  });
  session.on('Network.requestServedFromCache', ({ requestId }) => { if (requests.has(requestId)) requests.get(requestId).from = 'cache'; });
  session.on('Network.responseReceived', ({ requestId, response }) => {
    const found = requests.get(requestId);
    if (!found) return;
    found.status = response.status;
    found.policy = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'cache-control')?.[1] ?? 'absent';
    if (response.status === 304) found.from = 'revalidated'; // No font bytes came.
  });
  const end = (requestId, body) => {
    requests.get(requestId).body = body;
    last = Date.now();
  };
  session.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
    const found = requests.get(requestId);
    if (!found) return;
    // Chrome does not always mark a second request that shares one download.
    if (encodedDataLength === 0 && found.status !== 304) found.from = 'cache';
    end(requestId, session.send('Network.getResponseBody', { requestId }).then(({ body, base64Encoded }) => Buffer.from(body, base64Encoded ? 'base64' : 'utf8'), error => error.message));
  });
  session.on('Network.loadingFailed', ({ requestId, errorText }) => { if (requests.has(requestId)) { requests.get(requestId).failed = errorText; end(requestId, errorText); } });
  return async () => {
    // Wait until each font request has ended and no new one starts for 300 ms.
    for (let i = 0; Date.now() - last < 300 || [...requests.values()].some(row => row.body === undefined); i++) {
      assert(i < 200, 'Font requests did not end: ' + JSON.stringify([...requests.values()].filter(row => row.body === undefined)));
      await new Promise(done => setTimeout(done, 50));
    }
    const found = [...requests.values()];
    requests.clear();
    const result = { network: [], revalidated: [], cache: [], policy: '' }, policies = new Set();
    for (const row of found) {
      assert(!row.failed, `${row.url} ${row.from} ${row.status}: ${row.failed}`);
      row.body = await row.body;
      if (row.from === 'network' && row.body instanceof Buffer) saved.set(row.url, row.body);
    }
    for (const row of found) {
      const body = row.from === 'network' ? row.body : saved.get(row.url);
      assert(body instanceof Buffer, `${row.url} ${row.from} ${row.status}: ${row.body}`);
      assert([200, 304].includes(row.status), `${row.url} ${row.status}`);
      const input = name.bytes(body);
      // The development overlay of Next.js has its own font.
      if (input === 'other') continue;
      result[row.from].push(input);
      if (row.from === 'network') policies.add(row.policy);
    }
    for (const list of ['network', 'revalidated', 'cache']) result[list].sort();
    result.policy = [...policies].join(' / ');
    return result;
  };
}

// With Cache Components, Next.js keeps the previous page in the document and hides it.
const painted = (page, path) => rendered(page, path === '/', 'main:not([style*="display: none"]) ');

const settle = async page => {
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.waitForTimeout(300);
};

async function state(page, path, name, origin, requests) {
  assert.equal(await page.locator('h1:visible').innerText(), pages[path]);
  const links = await page.locator('link[rel=preload][as=font]').evaluateAll(all => all.map(link => new URL(link.href).pathname));
  const preloads = [];
  for (const link of links) preloads.push(await name(origin, link));
  return { preloads: preloads.sort(), ...await requests(), faces: await painted(page, path), same: await page.evaluate(() => window.sameDocument === true) };
}

async function follow(page, origin, to) {
  await page.locator('header a:visible').focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + to, { waitUntil: 'commit' }); // A held preload delays the load event.
  await page.getByRole('heading', { level: 1, name: pages[to] }).waitFor();
}

// Open one page, follow its link and go Back.
async function journey(browser, origin, name, start) {
  const context = await browser.newContext({ viewport: { width: 320, height: 380 } });
  try {
    const page = await context.newPage(), requests = await watch(page, name), other = start === '/' ? '/notes/' : '/';
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + start);
    await settle(page);
    const direct = await state(page, start, name, origin, requests);
    await page.evaluate(() => { window.sameDocument = true; });
    await follow(page, origin, other);
    await settle(page);
    const visit = await state(page, other, name, origin, requests);
    await page.evaluate(() => { window.sameDocument ??= false; });
    await page.goBack();
    await page.getByRole('heading', { level: 1, name: pages[start] }).waitFor();
    await settle(page);
    const back = await state(page, start, name, origin, requests);
    assert.deepEqual(errors, []);
    for (const [step, path] of [[direct, start], [visit, other], [back, start]]) assert.deepEqual(step.faces, faces[path], start + ' ' + path);
    return { direct, visit, back };
  } finally {
    await context.close();
  }
}

// Hold the fonts that only the next page needs. Its text must be readable and must not move much.
async function slow(browser, origin, name, start) {
  const context = await browser.newContext({ viewport: { width: 320, height: 380 } });
  const gate = Promise.withResolvers(), other = start === '/' ? '/notes/' : '/';
  const held = new Set();
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.shifts = [];
      new PerformanceObserver(list => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.shifts.push(entry.value); })
        .observe({ type: 'layout-shift', buffered: true });
    });
    await page.route(/\.woff2/, async route => {
      const input = await name(origin, new URL(route.request().url()).pathname);
      if (needed[other].includes(input) && !needed[start].includes(input)) {
        held.add(input);
        await gate.promise;
      }
      await route.continue().catch(() => {});
    });
    await page.goto(origin + start);
    // A prefetch of the next page can already wait for its fonts here.
    await page.waitForTimeout(500);
    await follow(page, origin, other);
    await page.waitForTimeout(700);
    const look = () => page.evaluate(() => [...document.querySelectorAll('header, h1, li, article p, footer')].filter(node => node.checkVisibility()).map(node => {
      const { top, height } = node.getBoundingClientRect();
      return [top, height].map(value => Math.round(value * 10) / 10);
    }));
    const fallback = await painted(page, other), before = await look(), waiting = [...held].sort();
    await page.evaluate(() => { window.shifts = []; });
    gate.resolve();
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.waitForTimeout(400);
    const after = await look(), shift = await page.evaluate(() => window.shifts.reduce((sum, value) => sum + value, 0));
    assert.deepEqual(await painted(page, other), faces[other]);
    return { held: waiting, fallback, moved: JSON.stringify(before) !== JSON.stringify(after), shift: Number(shift.toFixed(6)) };
  } finally {
    gate.resolve();
    await context.close();
  }
}

// Change the revision field of two fonts. Both stay valid and look the same.
function revise(work) {
  for (const input of ['latin', 'dial']) {
    const path = join(work, 'assets', input + '.woff2'), bytes = readFileSync(path);
    bytes[27] ^= 1;
    writeFileSync(path, bytes);
  }
}

async function open(browser, origin, name) {
  const context = await browser.newContext({ viewport: { width: 320, height: 380 } });
  const page = await context.newPage(), requests = await watch(page, name);
  await page.goto(origin + '/');
  await settle(page);
  await requests();
  await page.evaluate(() => { window.sameDocument = true; });
  return { context, page, requests };
}

// What an open page does after the change, and what it takes to see the new fonts.
async function liveEdit(browser, origin, name, work) {
  // The watcher must name the new bytes, also at an old address.
  let current = name;
  const latest = Object.assign((...at) => current(...at), { bytes: bytes => current.bytes(bytes) });
  const { context, page, requests } = await open(browser, origin, latest);
  try {
    revise(work);
    current = name = namer(work);
    await page.waitForTimeout(6000);
    const automatic = { same: await page.evaluate(() => window.sameDocument === true), ...await requests(), faces: await painted(page, '/') };
    await page.reload();
    await settle(page);
    return { automatic, reload: await state(page, '/', name, origin, requests) };
  } finally {
    await context.close();
  }
}

// What each step must do: new or same document, preload links, full downloads and 304 replies.
// Cache hits are in the report only, because Chrome can merge a preload with its use.
const home = 'dial latin', every = 'dial dial-italic latin', text = 'latin latin-ext', clock = 'dial dial-italic';
const forever = 'public, max-age=31536000, immutable', blood = { dev: 'no-store', start: forever }, nextjs = { dev: forever, start: forever };
const astro = { dev: 'no-store, no-cache, must-revalidate, max-age=0', start: 'no-cache' };
const policies = { shared: blood, split: blood, next: nextjs, 'next-cache': nextjs, baseline: astro, upgrade: astro };
const visits = (direct, visit, back) => ({ direct, visit, back });
const expected = {
  shared: {
    dev: {
      '/': visits(['new', home, every], ['same', 'latin', 'latin-ext'], ['same', home, 'dial']),
      // `no-store` makes the preload and its use two downloads.
      '/notes/': visits(['new', 'latin', text], ['same', home, 'dial ' + clock], ['same', 'latin', '']),
      automatic: ['new', , every], reload: ['new', home, every],
    },
    start: {
      '/': visits(['new', home, every], ['same', 'latin', 'latin-ext'], ['same', home, '']),
      '/notes/': visits(['new', 'latin', text], ['same', home, clock], ['same', 'latin', '']),
      openTab: ['same', 'latin', text], nextDocument: ['new', home, 'dial'],
    },
  },
  split: {
    dev: {
      '/': visits(['new', home, every], ['new', 'latin', text], ['new', home, every]),
      '/notes/': visits(['new', 'latin', text], ['new', home, every], ['new', 'latin', text]),
      automatic: ['new', , every], reload: ['new', home, every],
    },
    start: {
      '/': visits(['new', home, every], ['new', 'latin', 'latin-ext'], ['new', home, '']),
      '/notes/': visits(['new', 'latin', text], ['new', home, clock], ['new', 'latin', '']),
      openTab: ['new', 'latin', text], nextDocument: ['new', home, 'dial'],
    },
  },
  next: {
    dev: {
      '/': visits(['new', every, every], ['same', every, 'latin-ext'], ['same', every, '']),
      '/notes/': visits(['new', 'latin', text], ['same', 'latin', clock], ['same', 'latin', '']),
      // The server keeps the font that it got from the provider.
      automatic: ['same', , 'dial'], reload: ['new', 'dial dial-italic old latin', ''],
    },
    start: {
      '/': visits(['new', every, every], ['same', every, 'latin-ext'], ['same', every, '']),
      // Link prefetches the schedule with its fonts.
      '/notes/': visits(['new', every, every + ' latin-ext'], ['same', every, ''], ['same', every, '']),
      openTab: ['same', every + ' missing missing', 'dial ' + text], nextDocument: ['new', every, ''],
    },
  },
  astro: {
    dev: {
      '/': visits(['new', home, every], ['same', 'latin', 'latin-ext'], ['same', home, clock]),
      '/notes/': visits(['new', 'latin', text], ['same', home, clock], ['same', 'latin', '']),
      automatic: ['new', , every], reload: ['new', home, every],
    },
    start: {
      '/': visits(['new', home, every], ['same', 'latin', 'latin-ext'], ['same', home, '', clock]),
      '/notes/': visits(['new', 'latin', text], ['same', home, clock], ['same', 'latin', '']),
      openTab: ['same', 'latin', text], nextDocument: ['new', home, 'dial', 'dial-italic latin'],
    },
  },
};
function verify({ target, mode, ...report }) {
  const want = { ...expected[target.startsWith('next') ? 'next' : targets[target].binary ? target : 'astro'][mode] };
  // The ETag of `astro preview` has the file time. A new build on 7.3.3 changes it for the same bytes.
  if (target === 'baseline' && mode === 'start') want.nextDocument = ['new', home, clock, 'latin'];
  const step = (label, got, [same, preloads, network, revalidated = '']) => {
    const seen = [got.same ? 'same' : 'new', preloads === undefined ? undefined : got.preloads.join(' '), got.network.join(' '), got.revalidated.join(' ')];
    assert.deepEqual(seen, [same, preloads, network, revalidated], `${target} ${mode} ${label}`);
  };
  for (const start of Object.keys(pages)) {
    for (const part of ['direct', 'visit', 'back']) step(`from ${start} ${part}`, report['from ' + start][part], want[start][part]);
    const { held, fallback, moved, shift } = report['slow ' + start];
    // Until the fonts arrive, installed ones paint both clocks, or the letter that Latin does not have.
    const clocks = start === '/notes/';
    assert.deepEqual(held, clocks ? ['dial', 'dial-italic'] : ['latin-ext'], `${target} ${mode} held fonts from ${start}`);
    const installed = fallback.filter(font => /^(Liberation|DejaVu)/.test(font));
    assert.deepEqual([installed.length, fallback.length, fallback.includes('Inter-Regular')], clocks ? [2, 3, true] : [1, 2, true], `${target} ${mode} fallback: ${fallback}`);
    assert.deepEqual([moved, shift], [false, 0], `${target} ${mode} layout from ${start}`);
  }
  const steps = Object.keys(pages).flatMap(start => Object.entries(report['from ' + start]).map(([part, got]) => [`from ${start} ${part}`, got]));
  steps.push(...Object.entries(mode === 'dev' ? report.change : { openTab: report.openTab, nextDocument: report.nextDocument }));
  for (const [part, { policy }] of steps) {
    assert(policy === '' || policy === policies[target][mode], `${target} ${mode} ${part} policy: ${policy}`);
  }
  // After the change, the document has each font that it needs, with the new bytes.
  for (const [part, path] of mode === 'dev' ? [['automatic', '/'], ['reload', '/']] : [['openTab', '/notes/'], ['nextDocument', '/']]) {
    const got = mode === 'dev' ? report.change[part] : report[part], all = new Set([...got.network, ...got.revalidated, ...got.cache]);
    assert.deepEqual(got.faces, faces[path], `${target} ${mode} ${part} faces`);
    if (!got.same) assert.deepEqual(needed[path].filter(input => !all.has(target.startsWith('next') && mode === 'dev' && input === 'latin' ? 'old latin' : input)), [], `${target} ${mode} ${part} fonts`);
  }
  if (mode === 'dev') for (const part of ['automatic', 'reload']) step('edit ' + part, report.change[part], want[part]);
  else for (const part of ['openTab', 'nextDocument']) step('release ' + part, report[part], want[part]);
}

for (const target of only && only !== 'all' ? [only] : Object.keys(targets)) {
  const native = targets[target].binary, next = target.startsWith('next');
  const folder = join(root, '..', native || next ? 'next' : 'astro/' + target), require = createRequire(join(folder, 'package.json'));
  if (!native) assert.equal(require(`./node_modules/${next ? 'next' : 'astro'}/package.json`).version, targets[target].version);
  let browser, work, home;
  const run = async extra => {
    const env = { PATH: process.env.PATH, HOME: home, LANG: 'C.UTF-8', TZ: 'UTC', CI: '1', BLOOD_OFFLINE: '1', ASTRO_TELEMETRY_DISABLED: '1', NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2', NO_COLOR: '1', ...extra };
    const options = { cwd: work, env }, cli = join(folder, 'node_modules', next ? 'next/dist/bin/next' : 'astro/bin/astro.mjs');
    const binary = resolve(process.env.FONT_BINARY ?? join(root, '../../build/tide'));
    // Do not block here. The build asks the font provider in this process.
    const build = async () => { if (!native) await promisify(execFile)(process.execPath, [cli, 'build'], { ...options, timeout: 120000 }); };
    const command = (kind, port) => native ? [binary, kind, target, ...(kind === 'start' ? [String(port)] : [])]
      : next ? [process.execPath, cli, kind, '--hostname', '127.0.0.1', '--port', String(port)]
        // Without this flag Astro starts a daemon when a coding agent runs the script.
        : [process.execPath, cli, kind === 'dev' ? 'dev' : 'preview', '--host', '127.0.0.1', '--port', String(port), '--ignore-lock'];
    for (const kind of ['dev', 'start']) {
      if (mode && mode !== kind) continue;
      const port = await freePort(), name = namer(work), report = { target, mode: kind, chrome: browser.version() };
      if (kind === 'start') await build();
      let tab;
      await running(command(kind, port), options, async origin => {
        for (const start of Object.keys(pages)) {
          report['from ' + start] = await journey(browser, origin, name, start);
          report['slow ' + start] = await slow(browser, origin, name, start);
        }
        if (kind === 'dev') report.change = await liveEdit(browser, origin, name, work);
        else tab = await open(browser, origin, name);
      });
      if (kind === 'start') {
        // Publish the change at the same address. One tab stays open during the release.
        revise(work);
        await build();
        await running(command(kind, port), options, async origin => {
          const fresh = namer(work);
          tab.requests = await watch(tab.page, fresh);
          await follow(tab.page, origin, '/notes/');
          await settle(tab.page);
          report.openTab = await state(tab.page, '/notes/', fresh, origin, tab.requests);
          await tab.page.goto(origin + '/');
          await settle(tab.page);
          report.nextDocument = await state(tab.page, '/', fresh, origin, tab.requests);
        }).finally(() => tab.context.close());
      }
      for (const input of inputs) cpSync(join(root, 'assets', input + '.woff2'), join(work, 'assets', input + '.woff2'));
      console.log(JSON.stringify(report));
      verify(report);
    }
  };
  try {
    work = mkdtempSync(join(native ? tmpdir() : folder, '.fonts-'));
    home = mkdtempSync(join(tmpdir(), 'tide-home-'));
    browser = await require('playwright').chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
    project(target, work, folder);
    if (next) await provider(work, run);
    else await run({});
  } finally {
    try { await browser?.close(); } finally {
      for (const path of [home, work]) if (path) rmSync(path, { recursive: true, force: true });
    }
  }
}
