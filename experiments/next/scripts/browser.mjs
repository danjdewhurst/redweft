import assert from 'node:assert/strict';
import { join } from 'node:path';

const names = { north: 'North Point', south: 'South Pier' };
const notes = page => page.getByRole('textbox', { name: 'Notes' });
const button = page => page.getByRole('button', { name: 'Night view' });
const trace = page => page.evaluate(() => window.events);
const count = (events, event) => events.filter(item => item === event).length;

async function reached(page, event, n = 1) {
  await page.waitForFunction(([event, n]) => window.events.filter(item => item === event).length >= n, [event, n]);
}

function ordered(events, ...steps) {
  let last = -1;
  for (const step of steps) {
    const index = events.indexOf(step);
    assert.ok(index > last, steps.join(' < ') + ' in ' + events.join(', '));
    last = index;
  }
}

async function rendered(page, id) {
  await page.getByRole('heading', { level: 1, name: names[id], exact: true }).waitFor();
  await page.evaluate(async () => { await document.activeViewTransition?.finished; });
  assert.equal(await page.title(), 'Harbour lights');
  assert.equal(new URL(page.url()).pathname, id === 'north' ? '/' : '/south/');
  assert.equal(await page.getByRole('main').count(), 1);
  assert.match(await page.locator('main p:last-of-type').innerText(), id === 'north' ? /Two gold flashes/ : /One red flash/);
  assert.equal(await page.getByRole('link').getAttribute('href'), id === 'north' ? '/south/' : '/');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function capture(page, mode, name) {
  if (!process.env.STUDIES_CAPTURE_DIR) return;
  const file = ['After', 'lights', mode, page.viewportSize().width, name].join('-') + '.png';
  await page.screenshot({ fullPage: true, path: join(process.env.STUDIES_CAPTURE_DIR, file) });
}

async function keyboardVisit(page) {
  await notes(page).focus();
  await page.keyboard.press('Tab');
  assert.ok(await page.getByRole('link').evaluate(node => node === document.activeElement));
  await page.keyboard.press('Enter');
}

async function direct({ page, mode }) {
  assert.equal((await page.goto('/')).status(), 200);
  for (const id of ['north', 'south']) {
    if (id === 'south') await keyboardVisit(page);
    await rendered(page, id);
    assert.equal(await button(page).count(), 0);
    if (page.viewportSize().width === 320) {
      assert.ok(await page.evaluate(() => {
        scrollTo(0, document.documentElement.scrollHeight);
        return scrollY > 0 && document.querySelector('nav a').getBoundingClientRect().bottom <= innerHeight;
      }));
    }
    await capture(page, mode, 'plain-' + id);
  }
  return { keyboard: true, stations: Object.values(names) };
}

// Hold real idle callbacks until the test has observed the interactive page.
// Count requests separately. Next can preload scripts before they run.
function observe({ holdIdle, fallback }) {
  window.events = [];
  addEventListener('lights', event => window.events.push(event.detail));
  addEventListener('load', () => window.events.push('window-load'));
  if (fallback) {
    window.requestIdleCallback = undefined;
    return;
  }
  // Chrome can withhold idle callbacks from a page with nothing to draw.
  // A timeout keeps every scenario from waiting forever.
  const idle = window.requestIdleCallback.bind(window);
  const request = callback => idle(callback, { timeout: 1000 });
  window.requestIdleCallback = request;
  if (!holdIdle) return;
  const cancel = window.cancelIdleCallback.bind(window);
  const pending = new Map();
  let handle = 0;
  window.requestIdleCallback = callback => {
    if (!holdIdle) return request(callback);
    window.events.push('idle-queued');
    pending.set(--handle, callback);
    return handle;
  };
  window.cancelIdleCallback = id => id < 0 ? pending.delete(id) : cancel(id);
  window.releaseIdle = () => new Promise(done => {
    holdIdle = false;
    for (const callback of pending.values()) {
      request(deadline => { window.events.push('idle-slot'); callback(deadline); });
    }
    pending.clear();
    request(() => done());
  });
}

async function lifecycle({ page, mode, native, requests }) {
  const base = Promise.withResolvers();
  const lens = Promise.withResolvers();
  await page.route('**/signals/base.js', async route => { await base.promise; await route.continue(); });
  await page.route('**/signals/lens.js', async route => { await lens.promise; await route.continue(); });
  if (native) {
    await page.route('**/south/', async route => {
      const response = await route.fetch();
      const inert = '<script>dispatchEvent(new CustomEvent("lights", {detail:"unexpected"}))</script>' +
        '<script data-redweft-script="notes" src="/signals/worker.js"></script>' +
        '<template data-redweft-script="/signals/worker.js"></template>' +
        '<template data-redweft-script="worker" data-src="/signals/worker.js"></template>';
      const body = (await response.text()).replace('</main>', inert + '</main>');
      await route.fulfill({ response, body });
    });
  }
  try {
    const firstScript = page.waitForRequest('**/signals/base.js');
    const dependency = page.waitForRequest('**/signals/lens.js');
    try {
      await page.goto('/', { waitUntil: 'commit' });
      await firstScript;
      await rendered(page, 'north');
      assert.deepEqual((await trace(page)).filter(item => item.includes(':')), []);
    } finally { base.resolve(); }
    await dependency;
    await reached(page, 'ready:notes');
    await reached(page, 'ready:seal-north');
    assert.ok(!requests.includes('north'));
  } finally { lens.resolve(); }
  await reached(page, 'ready:north');
  await reached(page, 'window-load');
  if (native) await reached(page, 'navigation');
  assert.ok(!requests.includes('idle'));
  await page.evaluate(() => window.releaseIdle());
  await reached(page, 'ready:idle');
  const first = await trace(page);
  ordered(first, 'run:base', 'run:key', 'run:notes', 'load:notes', 'ready:notes');
  ordered(first, 'run:key', 'run:seal');
  ordered(first, 'run:key', 'run:lens', 'load:lens', 'ready:lens', 'run:north', 'load:north', 'ready:north');
  ordered(first, 'window-load', 'idle-queued', 'idle-slot', 'run:idle', 'load:idle', 'ready:idle');
  assert.ok(!requests.includes('south'));
  await notes(page).fill('Low tide');
  await notes(page).evaluate(node => { window.original = node; });
  await capture(page, mode, 'north');

  for (const [id, visit] of [['north', 1], ['south', 1], ['north', 2], ['south', 2]]) {
    if (visit === 2) {
      if (id === 'north') await page.goBack();
      else await page.goForward();
    } else if (id === 'south') await keyboardVisit(page);
    await rendered(page, id);
    await reached(page, 'ready:' + id, visit);
    assert.ok(await notes(page).evaluate(node => window.original === node));
    assert.equal(await notes(page).inputValue(), 'Low tide');
    assert.equal(await button(page).getAttribute('aria-pressed'), 'false');
    await button(page).press('Space');
    assert.equal(await button(page).getAttribute('aria-pressed'), 'true');
    const glow = await page.locator('main.night .print').evaluate(node => getComputedStyle(node, '::before').backgroundColor);
    assert.equal(glow, id === 'north' ? 'rgb(255, 223, 132)' : 'rgb(255, 136, 100)');
    if (native && visit === 1 && id === 'north') {
      await button(page).evaluate(node => { window.oldButton = node; });
    }
    if (visit === 1 && id === 'south') {
      if (native) {
        assert.equal(await page.locator('main script[src="/signals/worker.js"]').count(), 1);
        assert.ok(await page.evaluate(() => {
          window.oldButton.click();
          return !window.oldButton.isConnected && window.oldButton.getAttribute('aria-pressed') === 'true';
        }));
      }
      await capture(page, mode, 'south-night');
    }
  }

  const events = await trace(page);
  const files = ['base', 'key', 'notes', 'lens', 'north', 'south', 'idle'];
  assert.deepEqual([...requests].sort(), [...files].sort());
  for (const id of files) {
    assert.equal(count(events, 'run:' + id), 1, id);
    if (['base', 'key'].includes(id)) continue;
    assert.equal(count(events, 'load:' + id), 1, id);
    assert.equal(count(events, 'ready:' + id), id === 'notes' ? 1 : id === 'lens' ? 4 : 2, id);
  }
  for (const id of ['seal', 'seal-north', 'seal-south']) {
    assert.equal(count(events, 'run:' + id), 1);
    assert.equal(count(events, 'load:' + id), 0);
    assert.equal(count(events, 'ready:' + id), id === 'seal' ? 4 : 2);
    const run = 'run:' + id, ready = 'ready:' + id;
    ordered(events, ...(native ? [run, ready] : [ready, run]));
  }
  assert.ok(!events.some(item => item === 'unexpected' || item.startsWith('error:') || item === 'run:worker'));
  return { requests, first, events, layoutRetained: true };
}

async function failure({ page, native, requests, missing }) {
  await page.route('**/signals/' + missing + '.js', route =>
    route.fulfill({ status: 404, contentType: 'text/javascript', body: '' }));
  await page.goto('/');
  await rendered(page, 'north');
  if (native) await reached(page, 'navigation');
  await reached(page, 'ready:notes');
  await reached(page, missing === 'idle' ? 'error:idle' : 'ready:idle');
  if (missing === 'base' && !native) await reached(page, 'ready:lens');
  else await reached(page, 'error:' + missing);
  const first = await trace(page);
  assert.ok(!first.includes('run:' + missing));
  assert.ok(!first.includes('ready:' + missing));
  assert.ok(!first.includes('load:' + missing));
  if (missing === 'idle') {
    await button(page).press('Space');
    assert.equal(await button(page).getAttribute('aria-pressed'), 'true');
  } else {
    assert.equal(await button(page).count(), 0);
    if (missing === 'base') {
      assert.ok(!first.includes('run:key'));
      assert.equal(requests.includes('key'), !native);
    }
    if (missing !== 'north') {
      assert.ok(!requests.includes('north'));
      if (native) await reached(page, 'error:north');
    } else {
      // A failed Next script can report load and then readiness on later
      // mounts. Check the actual feature before revealing its control.
      for (const visit of [1, 2]) {
        await keyboardVisit(page);
        await rendered(page, 'south');
        await reached(page, 'ready:south', visit);
        await button(page).waitFor();
        await keyboardVisit(page);
        await rendered(page, 'north');
        if (native) await reached(page, 'error:north', visit + 1);
        else await reached(page, visit === 1 ? 'load:north' : 'ready:north');
        assert.equal(await button(page).count(), 0);
      }
      const callbacks = (await trace(page)).filter(item => item.endsWith(':north'));
      assert.deepEqual(callbacks, native ? Array(3).fill('error:north') : ['error:north', 'load:north', 'ready:north']);
    }
  }
  assert.equal(count(requests, missing), 1);
  return { requests, events: await trace(page) };
}

// Leave before the response or idle slot, then remount the same script.
async function leave({ page, native, requests, idle }) {
  const deferred = Promise.withResolvers();
  const id = idle ? 'idle' : 'north';
  if (!idle) await page.route('**/signals/north.js', async route => {
    await deferred.promise;
    await route.continue();
  });
  try {
    const pending = idle ? null : page.waitForRequest('**/signals/north.js');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await rendered(page, 'north');
    if (native) await reached(page, 'navigation');
    if (idle) {
      await reached(page, 'window-load');
      await reached(page, 'idle-queued');
      await reached(page, 'ready:north');
      assert.ok(!requests.includes('idle'));
    } else await pending;
    await keyboardVisit(page);
    await rendered(page, 'south');
    await reached(page, 'ready:south');
  } finally { deferred.resolve(); }
  if (idle) await page.evaluate(() => window.releaseIdle());
  if (native && idle) assert.ok(!requests.includes('idle'));
  else await reached(page, 'load:' + id);
  const away = await trace(page);
  assert.equal(count(away, 'ready:' + id), native ? 0 : 1);
  await page.goBack();
  await rendered(page, 'north');
  await reached(page, 'ready:' + id, native ? 1 : 2);
  await button(page).waitFor();
  assert.equal(count(requests, id), 1);
  const events = await trace(page);
  assert.equal(count(events, 'load:' + id), 1);
  assert.equal(count(events, 'run:' + id), 1);
  return { requests, readyWhileAway: away.includes('ready:' + id), events };
}

// Leave while a prerequisite is loading. The departed page must not start
// its own script. A return visit starts it once.
async function prerequisite({ page, requests }) {
  const lens = Promise.withResolvers();
  await page.route('**/signals/lens.js', async route => { await lens.promise; await route.continue(); });
  try {
    const pending = page.waitForRequest('**/signals/lens.js');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await reached(page, 'navigation');
    await pending;
    await keyboardVisit(page);
    await rendered(page, 'south');
  } finally { lens.resolve(); }
  await reached(page, 'ready:south');
  assert.ok(!requests.includes('north'), 'a departed page started its script');
  await page.goBack();
  await rendered(page, 'north');
  await reached(page, 'ready:north');
  await button(page).waitFor();
  assert.deepEqual(['lens', 'north', 'south'].map(id => count(requests, id)), [1, 1, 1]);
  return { requests, events: await trace(page) };
}

// A rejected observer or a missing inline function is reported. Neither
// stops the other markers.
async function observers({ page }) {
  await page.route('**/markers/', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><body>' + ['notes', 'seal', 'seal-north', 'notes']
      .map(id => `<template data-redweft-script="${id}"></template>`).join(''),
  }));
  await page.goto('/markers/');
  await page.evaluate(async () => {
    window.unhandled = 0;
    addEventListener('unhandledrejection', () => { window.unhandled++; });
    const { watchScripts } = await import('/loader.js');
    await watchScripts(new Map([
      ['notes', { async onReady() { window.events.push('ready:notes'); throw new Error('failed observer'); } }],
      ['seal', { name: 'seal', inline() { window.events.push('run:' + this.name); }, onReady: () => window.events.push('ready:seal') }],
    ]));
  });
  await reached(page, 'ready:notes', 2);
  await reached(page, 'ready:seal');
  ordered(await trace(page), 'run:seal', 'ready:seal');
  await page.evaluate(() => new Promise(done => setTimeout(done)));
  assert.equal(await page.evaluate(() => window.unhandled), 0);
  return { events: await trace(page) };
}

// Use the actual Blood-generated module with concurrent subscribers. There
// is no lens marker. Both north markers depend on that one file.
async function subscribers({ page, requests }) {
  const pair = '<template data-redweft-script="north"></template><template data-redweft-script="seal"></template>';
  await page.route('**/markers/', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><body>' + pair + pair,
  }));
  await page.goto('/markers/');
  await page.evaluate(async () => {
    const { watchScripts } = await import('/loader.js');
    await watchScripts(new Map([
      ['north', {
        onLoad: () => window.events.push('load:north'),
        onReady: () => window.events.push('ready:north'),
      }],
      ['seal', {
        async inline() { window.events.push('run:seal'); throw new Error('failed inline'); },
        onError: () => window.events.push('error:seal'),
        onReady: () => window.events.push('ready:seal'),
      }],
    ]));
  });
  await reached(page, 'ready:north', 2);
  await reached(page, 'error:seal', 2);
  const events = await trace(page);
  assert.deepEqual(requests, ['base', 'key', 'lens', 'north']);
  assert.deepEqual(events.filter(item => item.endsWith(':north')), ['run:north', 'load:north', 'ready:north', 'ready:north']);
  assert.deepEqual(events.filter(item => item.endsWith(':seal')), ['run:seal', 'error:seal', 'error:seal']);
  return { requests, events };
}

export async function inspect(browser, origin, mode, stage) {
  const native = mode === 'redweft';
  const results = {};
  async function scenario(name, width, check, options = {}) {
    stage(name);
    const page = await browser.newPage({ baseURL: origin, javaScriptEnabled: check !== direct,
      viewport: { width, height: width === 320 ? 320 : 800 } });
    page.setDefaultTimeout(15000);
    const requests = [], errors = [], bootstrap = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.origin !== origin) errors.push('Non-local request');
      if (url.pathname.startsWith('/signals/')) requests.push(url.pathname.split('/').at(-1).slice(0, -3));
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (options.missing && message.location().url === origin + '/signals/' + options.missing + '.js' &&
          message.text().startsWith('Failed to load resource: the server responded with a status of 404')) return;
      if (!native && options.missing === 'base' && message.type() === 'error' && message.text() === 'Event') {
        bootstrap.push(message.args()[0]);
        return;
      }
      if (['warning', 'error'].includes(message.type())) errors.push('console ' + message.text());
    });
    try {
      await page.addInitScript(observe, options);
      results[name] = await check({ page, mode, native, requests, ...options });
      if (!native && options.missing === 'base') {
        assert.equal(bootstrap.length, 1);
        assert.deepEqual(await bootstrap[0].evaluate(event => [event.type, event.target.src]),
          ['error', origin + '/signals/base.js']);
      }
      assert.deepEqual(errors.sort(), options.expected ?? []);
    } catch (error) {
      console.error({ events: await trace(page).catch(() => []), requests, errors });
      throw error;
    } finally { await page.close(); }
  }
  for (const width of [320, 1280]) {
    await scenario('direct-' + width, width, direct);
    await scenario('navigation-' + width, width, lifecycle, { holdIdle: true });
  }
  for (const missing of ['north', 'lens', 'idle', 'base']) {
    await scenario('missing-' + missing, 1280, failure, { missing, fallback: missing === 'lens' });
  }
  await scenario('leave-during-load', 1280, leave);
  await scenario('leave-before-idle', 1280, leave, { holdIdle: true, idle: true });
  if (native) {
    await scenario('concurrent-markers', 1280, subscribers);
    await scenario('leave-during-prerequisite', 1280, prerequisite);
    await scenario('observer-errors', 1280, observers, {
      expected: ['Supply an inline function for seal-north.', 'failed observer', 'failed observer'],
    });
  }
  return results;
}
