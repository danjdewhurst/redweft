// Check both the raw HTTP documents and the live DOM. A duplicate must fail
// even when its value is identical. Never count strings embedded in Flight.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const publication = 'https://light.test';
const description = 'Two views of a coastline, printed by hand in a small studio by the sea.';
const agents = ['Mozilla/5.0 Chrome/159', 'Twitterbot/1.0', 'facebookexternalhit/1.1'];
const pathFor = print => '/prints/' + print.slug + '/';

function snapshot(source) {
  const doc = source === undefined ? document : new DOMParser().parseFromString(source, 'text/html');
  const fields = {};
  const tags = 'title,meta[name=robots],meta[name=description],meta[property^="og:"],meta[name^="twitter:"],' +
    'link[rel~=canonical],link[rel~=alternate],link[rel~=icon]';
  for (const el of doc.querySelectorAll(tags)) {
    const key = el.rel === 'alternate' ? 'alternate:' + el.hreflang :
      el.rel || el.name || el.getAttribute('property') || 'title';
    if (!doc.head.contains(el)) throw Error('Metadata outside head: ' + key);
    if (Object.hasOwn(fields, key)) throw Error('Duplicate metadata: ' + key);
    fields[key] = el.getAttribute('href') ?? el.getAttribute('content') ?? el.textContent;
  }
  // Cache Components retains hidden page bodies. Inspect all metadata above,
  // and compare the active page's content with the direct response.
  const content = selector => [...doc.querySelectorAll('main ' + selector)]
    .filter(node => source !== undefined || node.checkVisibility());
  return {
    fields, react: doc.documentElement.dataset.serverReact,
    links: content('a').map(el => el.getAttribute('href')),
    images: content('img').map(el => el.getAttribute('src')),
    headings: content('h1').map(el => el.textContent),
  };
}

function expected(path, print, { native, mode, origin }, fields) {
  const home = path === '/';
  const listing = path === '/prints/';
  const missing = !print && !home && !listing;
  const title = home ? 'Light Index' : listing ? 'Sun studies · Light Index' : missing ? 'Print not found' :
    print.title + (print.absolute ? '' : ' · Sun studies');
  const nested = listing || (print && !print.absolute);
  const icon = nested ? '/prints/icon' : '/icon';
  if (native) assert.match(fields.icon, new RegExp('^' + icon + '[.][a-f0-9]{16}[.]png$'));
  else if (print?.absolute) assert.equal(fields.icon, '/icon.svg');
  else assert.match(fields.icon, new RegExp('^' + icon + '[.]svg[?]icon[.][a-z0-9]+[.]svg$'));
  const meta = {
    title, description: print?.description ?? description, icon: fields.icon,
    robots: missing ? 'noindex' : print?.absolute ? 'index, nofollow' : 'index, follow',
    'og:title': print?.title ?? title, 'og:description': print?.description ?? description,
    'og:site_name': home ? 'Light Index' : 'Light Index Editions', 'og:type': print ? 'article' : 'website',
  };
  if (!missing) meta.canonical = publication + path;
  if (nested) meta['alternate:en-GB'] = publication + path;
  if (home || print) meta['og:url'] = publication + path;
  if (print) {
    const image = new URL(fields['og:image']);
    const base = !native && mode === 'dev' && !print.absolute ? origin.replace('127.0.0.1', 'localhost') : publication;
    assert.equal(image.origin, base);
    assert.equal(image.hash + image.username + image.password, '');
    const stem = path + 'opengraph-image';
    if (native) assert.match(image.pathname, new RegExp('^' + stem + '/card[.][a-f0-9]{16}[.]png$'));
    else assert.equal(image.pathname, stem + (mode === 'export' ? '' : '/card.png'));
    if (print.absolute || native) assert.equal(image.search, print.absolute ? '?proof=1' : '');
    else assert.match(image.search, /^[?][a-f0-9]{16}$/);
    meta['og:image'] = image.href;
    meta['og:image:type'] = 'image/png';
    meta['og:image:width'] = '1200';
    meta['og:image:height'] = '630';
    meta['og:image:alt'] = print.absolute ? 'Proof · ' + print.alt :
      !native && mode === 'export' ? 'A coastal print from Sun studies' : print.alt;
  }
  if (!native) {
    meta['twitter:card'] = print ? 'summary_large_image' : 'summary';
    for (const key of ['title', 'description', 'image', 'image:type', 'image:width', 'image:height', 'image:alt']) {
      if ('og:' + key in meta) meta['twitter:' + key] = meta['og:' + key];
    }
  }
  assert.deepEqual(fields, meta, path);
}

// Fetch only the local representation. Even an incorrect canonical or social
// URL must never direct the checker to an external host.
async function request(origin, path, status, agent = agents[1]) {
  assert.ok(path.startsWith('/') && !path.startsWith('//'));
  const reply = await fetch(origin + path, {
    headers: { 'User-Agent': agent }, redirect: 'manual', signal: AbortSignal.timeout(45000),
  });
  assert.equal(reply.status, status, agent + ' ' + path);
  return reply;
}

async function imageCheck(page, origin, url, native, print) {
  const { pathname, search } = new URL(url, origin);
  const response = await request(origin, pathname + search, 200);
  const data = Buffer.from(await response.arrayBuffer());
  if (!native && !print) {
    assert.match(response.headers.get('content-type'), /^image\/svg\+xml/);
    assert.deepEqual(data, readFileSync(join(import.meta.dirname, 'app', pathname)));
    return;
  }
  assert.match(response.headers.get('content-type'), /^image\/png/);
  if (native) assert.equal(pathname.split('.').at(-2), createHash('sha256').update(data).digest('hex').slice(0, 16));
  const samples = print ? [[10, 10], print.evening ? [376, 199] : [772, 284]] : [[16, 16]];
  const decoded = await page.evaluate(async ({ png, samples }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.fromBase64(png)], { type: 'image/png' }));
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return [bitmap.width, bitmap.height, ...samples.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])];
  }, { png: data.toString('base64'), samples });
  if (print) {
    const sky = print.evening ? [49, 95, 139, 255] : [255, 214, 144, 255];
    assert.deepEqual(decoded, [1200, 630, sky, [...Buffer.from(print.ink, 'hex'), 255]], pathname);
  } else {
    const mark = pathname.startsWith('/prints/') ? [255, 214, 122, 255] : [223, 83, 43, 255];
    assert.deepEqual(decoded, [32, 32, mark], pathname);
  }
}

async function publicationFiles(page, origin, paths) {
  const robots = await request(origin, '/robots.txt', 200);
  assert.match(robots.headers.get('content-type'), /^text\/plain/);
  assert.equal(await robots.text(), 'User-Agent: *\nAllow: /\nDisallow: /drafts/\n\nSitemap: ' + publication + '/sitemap.xml\n');
  const sitemap = await request(origin, '/sitemap.xml', 200);
  assert.match(sitemap.headers.get('content-type'), /^application\/xml/);
  const entries = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror') || doc.documentElement.namespaceURI !== 'http://www.sitemaps.org/schemas/sitemap/0.9') {
      throw Error('Malformed sitemap');
    }
    return [...doc.querySelectorAll('urlset > url > loc')].map(el => el.textContent);
  }, await sitemap.text());
  assert.deepEqual(entries, paths.map(path => publication + path));
  return entries;
}

async function documents(page, options) {
  const { native, origin, mode, prints, previous, stage } = options;
  const paths = ['/', '/prints/', ...prints.map(pathFor)];
  const missing = previous?.path ?? '/prints/absent/';
  const pages = {};
  const missingResponses = [];
  const cached = !native && options.cacheComponents && mode === 'production';
  let missingFields;
  for (const path of [...paths, missing]) {
    const print = prints.find(item => pathFor(item) === path);
    for (const agent of agents) {
      stage(agent + ' ' + path);
      const cold = cached && agent === agents[0];
      const reply = await request(origin, path, path === missing && !cold ? 404 : 200, agent);
      const text = await reply.text();
      if (path === missing) missingResponses.push({ agent, status: reply.status });
      if (path === missing && mode === 'export') {
        assert.equal(text, '');
        continue;
      }
      assert.match(reply.headers.get('content-type'), /^text\/html/);
      const state = await page.evaluate(snapshot, text);
      expected(path, print, options, state.fields);
      if (path === missing) {
        if (missingFields) assert.deepEqual(state.fields, missingFields, agent);
        missingFields = state.fields;
        continue;
      }
      if (!native) assert.equal(state.react, '19.3.0-canary-89d7b2b4-20261123');
      if (previous) assert.ok(!text.includes(previous.path), 'Retired path in HTML: ' + path);
      assert.deepEqual(state.headings, [print?.title ?? (path === '/' ? 'Light Index' : 'Sun studies')]);
      assert.deepEqual(state.links, print ? prints.filter(p => p !== print).map(pathFor) :
        path === '/' ? ['/prints/'] : prints.map(pathFor));
      if (pages[path]) assert.deepEqual(state, pages[path], agent);
      pages[path] = state;
    }
  }
  if (cached) {
    stage('ordinary request after crawler visits ' + missing);
    const reply = await request(origin, missing, 404, agents[0]);
    const { fields } = await page.evaluate(snapshot, await reply.text());
    assert.deepEqual(fields, { robots: 'noindex' });
    missingResponses.push({ agent: agents[0], status: reply.status, fields });
    // Chrome tries its own fallback for this response without an icon.
    await (await request(origin, '/favicon.ico', 404, agents[0])).arrayBuffer();
  }
  stage('icons and generated previews');
  for (const icon of new Set(paths.map(path => pages[path].fields.icon))) {
    await imageCheck(page, origin, icon, native);
  }
  const images = [];
  for (const print of prints) {
    const state = pages[pathFor(print)];
    await imageCheck(page, origin, state.fields['og:image'], native, print);
    const image = new URL(state.fields['og:image']).pathname;
    assert.deepEqual(state.images, [image]);
    images.push(image);
  }
  assert.deepEqual(pages['/'].images, [images[0]]);
  assert.deepEqual(pages['/prints/'].images, images);
  if (previous) {
    const retired = new URL(previous.image);
    await (await request(origin, retired.pathname + retired.search, 404)).arrayBuffer();
  }
  stage('robots.txt and sitemap.xml');
  const sitemap = await publicationFiles(page, origin, paths);
  return { pages, sitemap, missing, missingFields, missingResponses, retiredImage: previous?.image };
}

async function journey(options, { pages, missing, missingFields }, width, scripted) {
  const { browser, origin, prints, stage, mode, native, previous } = options;
  const cached = !native && options.cacheComponents && mode === 'production';
  const page = await browser.newPage({
    baseURL: origin, javaScriptEnabled: scripted, reducedMotion: 'reduce',
    viewport: { width, height: width === 320 ? 320 : 800 },
  });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    if (msg.location().url === origin + missing && msg.text().includes('404')) return;
    if (cached && page.url() === origin + missing &&
        msg.location().url === origin + '/favicon.ico' && msg.text().includes('404')) return;
    errors.push({ url: msg.location().url, message: msg.text() });
  });
  const [first, second] = prints.map(pathFor);
  const label = (scripted ? 'navigation' : 'script-free') + ' ' + width;
  const visits = [];
  async function capture(view) {
    if (!process.env.STUDIES_CAPTURE_DIR || (previous && view !== prints[0].slug)) return;
    const phase = !previous && view === prints[0].slug ? 'Before' : 'After';
    const run = options.cacheComponents ? 'cached-' + mode : mode;
    const filename = [phase, run, native ? 'redweft' : 'next', width, view].join('-');
    await page.screenshot({ path: join(process.env.STUDIES_CAPTURE_DIR, filename + '.png'), fullPage: true });
  }
  async function verify(path) {
    stage(label + ' ' + path);
    await page.waitForURL(origin + path);
    await page.getByRole('heading', { level: 1, name: pages[path].headings[0], exact: true }).waitFor();
    await page.locator('link[rel="canonical"][href="' + publication + path + '"]').waitFor({ state: 'attached' });
    await page.evaluate(async () => { await Promise.all([...document.images].map(img => img.decode())); });
    assert.deepEqual(await page.evaluate(snapshot), pages[path], label + ' ' + path);
    if (scripted) assert.ok(await page.evaluate(() => document.querySelector('header') === window.savedHeader), 'Hard reload');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow');
    visits.push(path);
    if (!scripted) await capture(path.split('/')[2] || path.split('/')[1] || 'home');
  }
  try {
    stage(label);
    if (!scripted) {
      for (const path of Object.keys(pages)) {
        assert.equal((await page.goto(path)).status(), 200);
        await verify(path);
        if (width === 320) {
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          assert.ok(await page.evaluate(() => scrollY > 0 && [...document.querySelectorAll('main a')].at(-1)
            .getBoundingClientRect().bottom <= innerHeight), path);
        }
      }
      await page.locator('main a').press('Enter');
      await verify(first);
    } else {
      await page.goto('/');
      await page.evaluate(() => { window.savedHeader = document.querySelector('header'); });
      await verify('/');
      await page.locator('header a').last().focus();
      await page.keyboard.press('Tab');
      assert.ok(await page.locator('main a').evaluate(node => node === document.activeElement));
      await page.keyboard.press('Enter');
      await verify('/prints/');
      await page.locator('main a:visible').first().press('Enter');
      await verify(first);
      await page.locator('main a:visible').press('Enter');
      await verify(second);
      await page.goBack();
      await verify(first);
      await page.goForward();
      await verify(second);
      await page.locator('header a').last().click();
      await verify('/prints/');
      await page.locator('header a').first().click();
      await verify('/');
    }
    if (mode !== 'export') {
      stage(label + ' ' + missing);
      assert.equal((await page.goto(missing)).status(), 404);
      if (native || scripted) {
        await page.getByRole('heading', { level: 1, name: 'Print not found' }).waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (scripted) await capture('missing');
      } else {
        assert.equal(await page.locator('body').innerText(), '');
      }
      assert.deepEqual((await page.evaluate(snapshot)).fields, cached && !scripted ? { robots: 'noindex' } : missingFields);
      visits.push(missing);
    }
    assert.deepEqual(errors, []);
    return visits;
  } finally {
    await page.close();
  }
}

export async function check(options) {
  const page = await options.browser.newPage();
  let result;
  try {
    result = await documents(page, options);
  } finally {
    await page.close();
  }
  result.visits = {};
  for (const width of [320, 1280]) {
    for (const scripted of [false, true]) {
      result.visits[(scripted ? 'soft' : 'direct') + width] = await journey(options, result, width, scripted);
    }
  }
  result.userAgents = agents;
  return result;
}
