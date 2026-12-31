import assert from 'node:assert/strict';
import { cpSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { compare } from '../fixture.mjs';
import { cli, production, request, serve } from './server.mjs';

const paths = { home: '/', visit: '/visit/', note: '/notes/ash/', desk: '/desk/?shift=late' };
const field = '#sample';
const accent = '#185998';
const poll = '/__redweft/revision';
const timeout = 15000;

// Match an editor's atomic save. A poll must never read a truncated file.
function replace(file, text) {
  writeFileSync(file + '.next', text);
  renameSync(file + '.next', file);
}

async function prepare(page) {
  const input = page.locator(field);
  await input.fill('Test tile 27');
  await page.evaluate(() => {
    window.yardDocument = true;
    window.scrollTo(0, 110);
  });
  assert.equal(await page.evaluate(() => scrollY), 110);
}

async function checkState(page, name, reload) {
  const state = await page.evaluate(() => ({
    old: Boolean(window.yardDocument),
    label: document.querySelector('#sample')?.value,
    focus: document.activeElement.id,
    scroll: scrollY,
    fits: document.documentElement.scrollWidth <= innerWidth,
  }));
  assert.equal(state.old, !reload, name + ' document');
  assert.equal(state.label, reload ? '' : 'Test tile 27', name + ' input');
  if (!reload) assert.equal(state.focus, 'sample', name + ' focus');
  assert.equal(state.scroll, 110, name + ' scroll');
  assert(state.fits, name + ' horizontal overflow');
}

async function disabled(browser, origin) {
  const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 320, height: 320 } });
  page.setDefaultTimeout(timeout);
  await page.goto(origin);
  for (const name of ['Clay Yard', 'Label a sample', 'Ash glaze']) {
    await page.keyboard.press('Tab');
    assert(await page.getByRole('link', { name }).evaluate(el => el === document.activeElement));
  }
  assert(await page.evaluate(() => scrollY > 0));
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + paths.note);
  await page.getByRole('heading', { name: 'Ash glaze' }).waitFor();
  return page;
}

async function visit(context, origin, log) {
  const { work, native, browser, capture } = context;
  const engine = native ? 'native' : 'astro';
  const manual = await disabled(browser, origin);
  const live = await browser.newContext({ viewport: { width: 320, height: 380 } });
  live.setDefaultTimeout(timeout);
  const tabs = {};
  const errors = [];
  for (const [name, path] of Object.entries(paths)) {
    const page = await live.newPage();
    if (name === 'home') await page.setViewportSize({ width: 1024, height: 380 });
    page.on('pageerror', error => errors.push(error.message));
    tabs[name] = page;
    const response = await page.goto(origin + path);
    assert.equal(response.status(), 200, path);
    if (native) assert.equal(response.headers()['cache-control'], 'no-store');
    await page.locator(field).waitFor();
    if (!native) await page.waitForLoadState('networkidle');
  }
  const { home, visit, note, desk } = tabs;
  const names = Object.keys(tabs);
  const all = fn => Promise.all(names.map(name => fn(tabs[name], name)));
  const write = (path, text) => replace(join(work, path), text);
  const read = path => readFileSync(join(work, path), 'utf8');
  const capturePair = async phase => {
    if (!capture) return;
    for (const name of ['home', 'note']) {
      await tabs[name].screenshot({ path: join(capture, [phase, engine, 'yard', name].join('-') + '.png'), fullPage: true });
    }
  };
  const checkText = async (page, selector, expected) =>
    assert.equal((await page.locator(selector).textContent()).trim(), expected, page.url() + ' ' + selector);

  // Wait for a positive observation in every tab. For an unchanged native
  // document, wait for the next poll acknowledging the new revision.
  let revision = 1;
  const acknowledged = page => page.waitForResponse(r => r.url() === origin + poll && r.status() === 204 &&
    r.request().headers()['x-redweft-revision'] === String(revision));
  async function edit(label, changed, save, missing) {
    await all(prepare);
    const reloaded = native ? changed : names;
    revision++;
    const settled = all(async (page, name) => {
      if (reloaded.includes(name)) {
        const reply = await page.waitForResponse(r => r.request().isNavigationRequest() && r.url() === origin + paths[name]);
        assert.equal(reply.status(), name === missing ? 404 : 200, label + ' ' + name);
        await page.waitForFunction(() => !window.yardDocument && document.readyState === 'complete');
      } else {
        await acknowledged(page);
      }
      if (name !== missing) await checkState(page, label + ' ' + name, reloaded.includes(name));
    });
    save();
    await settled;
    console.log('  ' + engine + ' · ' + label + ' · reloaded ' + reloaded.join(', '));
  }

  async function rejected(path, value, problem, code) {
    await all(prepare);
    write(path, value);
    const deadline = Date.now() + timeout;
    while (!problem.test(log()) && Date.now() < deadline) await delay(50);
    assert.match(log(), problem);
    if (native) {
      for (const command of ['inspect', 'build', 'dev']) cli(context, command, 1, code);
      assert.equal((await request(origin + poll)).text, String(revision));
    }
    await all((page, name) => checkState(page, 'invalid ' + name, false));
  }

  async function restore(name, path, value) {
    const page = tabs[name];
    const loaded = native ? page.waitForResponse(r => r.request().isNavigationRequest() &&
      r.url() === origin + paths[name] && r.status() === 200) : null;
    write(path, value);
    revision++;
    await home.locator(`a[href="${paths[name]}"]`).waitFor();
    if (native) {
      await loaded;
      await all(acknowledged);
    } else {
      await home.waitForLoadState('networkidle');
      assert.equal(await page.locator(field).count(), 0);
      assert.equal((await page.reload()).status(), 200);
      await all(page => page.waitForLoadState('networkidle'));
    }
    console.log('  ' + engine + ' · restored ' + name + (native ? ' automatically' : ' after manual reload'));
  }

  try {
    await checkText(desk, 'section p', 'Evening shift');
    assert.match((await request(origin + '/desk/')).text, /Morning shift/);
    if (native) {
      const get = await request(origin + paths.desk);
      const head = await request(origin + paths.desk, 200, { method: 'HEAD' });
      assert.equal(head.text, '');
      assert.equal(head.headers.get('content-length'), String(Buffer.byteLength(get.text)));
      for (const url of ['/src/Seal.html', '/notes/ash.md', '/routes.json', '/pages/visit.md']) {
        await request(origin + url, 404);
      }
      await request(origin + '/desk/', 403, { method: 'POST' });
      await request(origin + '/desk/', 405, { method: 'POST', headers: { origin } });
      assert.equal((await request(origin + poll)).text, '1');
      // An unrelated, malformed URL must not block the valid stylesheet.
      await desk.evaluate(() => {
        const bad = document.createElement('link');
        bad.rel = 'stylesheet';
        bad.href = 'http://127.0.0.1:bad/yard.css';
        document.head.prepend(bad);
      });
    }
    await all(prepare);
    await capturePair('Before');
    const css = 'src/yard.css';
    write(css, read(css).replace('#ac4728', accent));
    revision++;
    await all(async (page, name) => {
      await page.waitForFunction(value => getComputedStyle(document.body).getPropertyValue('--accent') === value, accent);
      await checkState(page, name + ' CSS', false);
    });
    await capturePair('After');
    console.log('  ' + engine + ' · CSS · all four documents, inputs, focus and scroll preserved');

    const component = 'src/Seal.html';
    const autumn = read(component).replace('Spring', 'Autumn');
    const mismatched = '<strong>Broken stamp</em>\n';
    if (native) {
      await rejected(component, mismatched, /Seal\.html +Check the static markup at byte/, /^fragment_invalid +src\/Seal\.html/);
      await checkText(home, 'strong', 'Spring firing');
      assert.match((await request(origin)).text, /<strong>Spring firing<\/strong>/);
    } else {
      // Astro passes this literal HTML through. Chrome repairs the nesting.
      await edit('mismatched component', [], () => write(component, mismatched));
      assert.match((await request(origin)).text, /<strong>Broken stamp<\/em>/);
      assert.match(await home.locator('section').textContent(), /Broken stamp/);
    }
    await edit('component', ['home', 'note'], () => write(component, autumn));
    for (const page of [home, note]) await checkText(page, 'strong', 'Autumn firing');
    const route = native ? 'pages/visit.md' : 'src/pages/visit.astro';
    const sunday = read(route).replace('Fridays', 'Sundays');
    await edit('route', ['visit'], () => write(route, sunday));
    await checkText(visit, 'section p', 'Open on Sundays');

    const entry = 'notes/ash.md';
    const green = read(entry).replace('Ash glaze', 'Green glaze');
    await edit('entry', ['home', 'note'], () => write(entry, green));
    await checkText(home, 'a[href="/notes/ash/"]', 'Green glaze');
    await checkText(note, 'h1', 'Green glaze');
    await checkText(manual, 'h1', 'Ash glaze');

    const invalid = green.replace('draft: false', 'draft: unknown').replace('Green glaze', 'Unfired study');
    const problem = native ? /notes\/ash\.md +Use true or false for 'draft'/ : /Failed to reload ash\.md[\s\S]*draft[\s\S]*boolean/;
    await rejected(entry, invalid, problem, /^frontmatter_type +notes\/ash\.md .*draft/);
    assert.equal((await manual.reload()).status(), 200);
    await checkText(manual, 'h1', 'Green glaze');
    assert.doesNotMatch((await request(origin)).text, /Unfired study/);

    const repaired = green.replace('Green glaze', 'Sea glaze');
    await edit('repair', ['home', 'note'], () => write(entry, repaired));
    await checkText(note, 'h1', 'Sea glaze');
    await checkText(home, 'a[href="/notes/ash/"]', 'Sea glaze');
    await checkText(manual, 'h1', 'Green glaze');
    await manual.reload();
    await checkText(manual, 'h1', 'Sea glaze');

    await edit('removed route', ['home', 'visit'], () => unlinkSync(join(work, route)), 'visit');
    await request(origin + paths.visit, 404);
    assert.equal(await home.locator('a[href="/visit/"]').count(), 0);
    await restore('visit', route, sunday);
    await checkText(visit, 'section p', 'Open on Sundays');

    const hidden = repaired.replace('draft: false', 'draft: true').replace('Sea glaze', 'Unfired study');
    await edit('draft', ['home', 'note'], () => write(entry, hidden), 'note');
    assert.equal(await home.locator('a[href="/notes/ash/"]').count(), 0);
    assert.doesNotMatch((await request(origin + paths.note, 404)).text, /Unfired study|Sea glaze|Oak ash leaves/);
    assert.doesNotMatch((await request(origin)).text, /Sea glaze|Unfired study|\/notes\/ash\//);
    if (native) {
      write(entry, hidden.replace('Oak ash', 'Elm ash'));
      assert.equal((await request(origin + poll)).text, String(revision));
      assert.equal(log().trim().split('\n').length, 2, 'Report each invalid edit once');
      for (const field of ['', 'drfat: true']) {
        write(entry, hidden.replace('draft: true', field));
        for (const command of ['inspect', 'build', 'dev']) {
          cli(context, command, 1, /^frontmatter_required +notes\/ash\.md .*'draft'/);
        }
        assert.equal((await request(origin + poll)).text, String(revision));
        assert.doesNotMatch((await request(origin + paths.note, 404)).text, /Unfired study|ash leaves/);
        assert.doesNotMatch((await request(origin)).text, /Unfired study|\/notes\/ash\//);
        assert.match(log(), /frontmatter_required +notes\/ash\.md .*'draft'/);
      }
      assert.equal(log().trim().split('\n').length, 3, 'Deduplicate repeated schema failures');
    }
    await restore('note', entry, repaired);
    await checkText(note, 'h1', 'Sea glaze');
    await checkText(home, 'a[href="/notes/ash/"]', 'Sea glaze');
    await edit('draft again', ['home', 'note'], () => write(entry, hidden), 'note');
    assert.deepEqual(errors, []);
  } finally {
    await live.close();
    await manual.close();
  }
}

// Pause one real poll across two successful builds. Then fail only the
// replacement stylesheet request. Both fallbacks must reload the live GET
// with its original query, without relying on normal polling intervals.
async function fallbacks({ browser, work }, origin) {
  const page = await browser.newPage({ viewport: { width: 320, height: 380 } });
  page.setDefaultTimeout(timeout);
  const gate = Promise.withResolvers();
  const url = origin + paths.desk;
  const sheet = join(work, 'src/yard.css');
  const css = readFileSync(sheet, 'utf8');
  const reload = async (name, trigger) => {
    const loaded = page.waitForResponse(r => r.request().isNavigationRequest() && r.url() === url);
    trigger();
    assert.equal((await loaded).status(), 200);
    await page.waitForFunction(() => !window.yardDocument && document.readyState === 'complete');
    await checkState(page, name, true);
    assert.equal(await page.locator('section p').innerText(), 'Evening shift');
  };
  try {
    await page.route(origin + poll, async route => { await gate.promise; await route.continue(); }, { times: 1 });
    const pending = page.waitForRequest(origin + poll);
    await page.goto(url);
    await prepare(page);
    await pending;
    let version = Number((await request(origin + poll)).text);
    for (const change of ['/* first */', '/* second */']) {
      replace(sheet, css + change);
      assert.equal((await request(origin + poll)).text, String(++version));
    }
    await reload('missed revision', gate.resolve);
    await prepare(page);
    let blocked = 0;
    await page.route(url => url.pathname === '/yard.css' && url.searchParams.has('__redweft'), route => {
      blocked++;
      return route.abort();
    });
    await reload('failed stylesheet', () => replace(sheet, css));
    assert.equal(blocked, 1);
    console.log('  native · missed revision and failed CSS · desk reloaded with original query');
  } finally {
    gate.resolve();
    await page.close();
  }
}

// Hold a real response while editing only its destination. The previous
// page can acknowledge that edit before the swap or receive its poll later.
async function delayedVisit({ browser, work }, origin, late) {
  const tab = await browser.newPage({ reducedMotion: 'reduce' });
  tab.setDefaultTimeout(timeout);
  const incoming = Promise.withResolvers();
  const resumePoll = Promise.withResolvers();
  const file = join(work, 'pages/visit.md');
  const before = readFileSync(file, 'utf8');
  const target = origin + paths.visit;
  try {
    const saved = await tab.request.get(target);
    assert.equal(saved.status(), 200);
    const revision = Number((await request(origin + poll)).text);
    await tab.route(target, async route => {
      await incoming.promise;
      await route.fulfill({ response: saved });
    }, { times: 1 });
    if (late) await tab.route(origin + poll, async route => {
      await resumePoll.promise;
      await route.continue();
    });
    const observed = late ? tab.waitForRequest(origin + poll) : tab.waitForResponse(r =>
      r.url() === origin + poll && r.status() === 204 && r.request().headers()['x-redweft-revision'] === String(revision + 1));
    await tab.goto(origin);
    const fetching = tab.waitForRequest(r => r.url() === target && !r.isNavigationRequest());
    await tab.locator('a[href="/visit/"]').evaluate(link => link.click());
    await fetching;
    replace(file, before + '\n\nRevised opening hours\n');
    await observed;
    const refreshed = tab.waitForResponse(r => r.request().isNavigationRequest() && r.url() === target);
    incoming.resolve();
    await tab.waitForURL(target);
    resumePoll.resolve();
    assert.equal((await refreshed).status(), 200);
    await tab.getByText('Revised opening hours').waitFor();
    console.log('  native · stale soft visit corrected · previous poll arrived ' + (late ? 'after swap' : 'before swap'));
  } finally {
    incoming.resolve();
    resumePoll.resolve();
    await tab.close();
    replace(file, before);
  }
}

await compare({
  source: 'development', entry: 'integration.development.main',
  prebuilt: process.env.YARD_BINARY, target: process.argv[2],
}, async context => {
  for (const native of [false, true]) {
    const work = native ? context.work + '-native' : context.work;
    if (native) cpSync(import.meta.dirname, work, { recursive: true });
    const app = { ...context, native, work };
    if (native) cli(app, 'unknown', 2, /^usage /);
    await production(app, false);
    await serve(app, async (origin, log) => {
      await visit(app, origin, log);
      if (native) {
        await fallbacks(app, origin);
        for (const late of [false, true]) await delayedVisit(app, origin, late);
      }
    });
    unlinkSync(join(work, native ? 'pages/visit.md' : 'src/pages/visit.astro'));
    await production(app, true);
    console.log('  ' + (native ? 'native' : 'astro') + ' · clean production output before and after edits');
  }
});
