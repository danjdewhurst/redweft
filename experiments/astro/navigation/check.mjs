import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { compare } from '../fixture.mjs';
import { serve } from './host.mjs';

const titles = { '/': 'Count the crossings', '/middle/': 'Watch the middle', '/turns/': 'Spot the turns' };
const next = page => page.locator('nav a').first();
const frames = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

// Observe the real router and the browser's actual view-transition pseudo-elements.
function observe() {
  window.trace = { events: [], transitions: [] };
  for (const type of [
    'astro:before-preparation', 'astro:after-preparation', 'astro:before-swap', 'astro:after-swap', 'astro:page-load',
    'redweft:before-swap', 'redweft:after-swap', 'study:script', 'study:boot', 'tally:mount', 'tally:dispose',
  ]) {
    document.addEventListener(type, event => {
      if (!event.navigationType) return window.trace.events.push(type);
      const entry = [type, event.navigationType];
      if (type.endsWith(':before-swap')) {
        entry.push(document.querySelector('h1').textContent, event.newDocument.querySelector('h1').textContent);
      }
      window.trace.events.push(entry);
    });
  }
  const start = document.startViewTransition.bind(document);
  document.startViewTransition = (...args) => {
    const transition = start(...args);
    const item = {};
    window.trace.transitions.push(item);
    transition.ready.then(() => {
      item.animations = document.getAnimations().map(animation => animation.effect.pseudoElement);
    }, error => { item.error = error.name; });
    transition.finished.then(() => { item.finished = true; });
    return transition;
  };
}

async function trace(page) {
  await page.waitForFunction(() => window.trace.transitions.every(item => item.finished));
  return page.evaluate(() => {
    const { events, transitions } = window.trace;
    return { events: events.splice(0), transitions: transitions.splice(0) };
  });
}

async function fresh(page, app, path) {
  await page.getByRole('heading', { name: titles[path] }).waitFor();
  await page.getByRole('button', { name: 'Add one' }).waitFor();
  assert.equal(await page.title(), titles[path] + ' · Motion notes');
  assert.deepEqual(await page.evaluate(() => {
    const video = document.querySelector('video');
    return [!!window.previous, video.paused, video.currentTime, document.querySelector('#tally').value];
  }), [false, true, 0, '0']);
  const events = ['study:script', 'study:boot'];
  if (!app.native) events.push('astro:page-load');
  events.push('tally:mount');
  assert.deepEqual(await trace(page), { events, transitions: [] });
}

async function visit(app, { path = '/', width = 320, disabled = false, reducedMotion = 'reduce', film }, run) {
  const { browser, origin, other } = app;
  const page = await browser.newPage({
    baseURL: origin, javaScriptEnabled: !disabled, reducedMotion, viewport: { width, height: width === 320 ? 560 : 700 },
  });
  page.setDefaultTimeout(8000);
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    if (![origin, other].includes(new URL(req.url()).origin)) errors.push(req.url());
    if (app.native && req.resourceType() === 'fetch' && req.headers()['redweft-stream'] !== '1') {
      errors.push('Missing soft stream negotiation on ' + req.url());
    }
    requests.push([req.resourceType(), req.url()]);
  });
  try {
    if (!disabled) await page.addInitScript(observe);
    if (film) await page.route(origin + '/track.webm', async route => {
      await film.promise;
      await route.continue();
    });
    await page.goto(path, { waitUntil: film ? 'domcontentloaded' : 'load' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (!disabled && !film) await fresh(page, app, path);
    await run(page, requests);
    assert.deepEqual(errors, []);
  } finally {
    film?.resolve();
    await page.close();
  }
}

// With scripts disabled Chrome does not run a page's animation-frame callbacks.
async function until(page, predicate) {
  const deadline = Date.now() + 8000;
  while (!await page.evaluate(predicate)) {
    assert(Date.now() < deadline, String(predicate));
    await delay(40);
  }
}

async function play(page) {
  const video = page.getByLabel('Gate study');
  assert.equal(await video.getAttribute('aria-describedby'), 'caption');
  assert(await page.locator('figcaption#caption').isVisible());
  await until(page, () => document.querySelector('video').readyState >= 2);
  assert.deepEqual(await video.evaluate(v => [v.controls, v.duration, v.videoWidth, v.videoHeight]), [true, 30, 640, 300]);
  await video.focus();
  await page.keyboard.press('Space');
  await until(page, () => document.querySelector('video').currentTime > 0.1);
}

async function edit(page) {
  await page.getByRole('spinbutton', { name: 'Your tally' }).focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('button:focus').count(), 1);
  await page.keyboard.press('Space');
  assert.equal(await page.locator('#tally').inputValue(), '2');
  assert.equal(await page.getByRole('status').innerText(), 'Tally 2');
}

const remember = page => page.evaluate(() => {
  const video = document.querySelector('video');
  const input = document.querySelector('#tally');
  window.previous = {
    video, time: video.currentTime, input, value: input.value, button: document.querySelector('button'),
  };
  return { paused: video.paused, focused: document.activeElement === video };
});

// Keep the old controls only in the test. A click on a detached button
// detects a missed cleanup even if the new widget appears to work.
async function swap(page, app, destination, action, kind = 'push') {
  const { pathname, hash, href } = new URL(destination, app.origin);
  const from = await page.locator('h1').innerText();
  const to = titles[pathname];
  const length = await page.evaluate(() => history.length);
  const { paused, focused } = await remember(page);
  await action();
  await page.waitForURL(href);
  await page.getByRole('heading', { name: to }).waitFor();
  await page.waitForFunction(() => window.trace.events.includes('tally:mount') &&
    document.querySelector('[aria-live]')?.textContent === document.title);
  const { events, transitions } = await trace(page);
  assert.deepEqual(events, app.native ? [
    ['redweft:before-swap', kind, from, to], 'tally:dispose', 'redweft:after-swap', 'tally:mount',
  ] : [
    ['astro:before-preparation', kind], 'astro:after-preparation',
    ['astro:before-swap', kind, from, to], 'tally:dispose', 'astro:after-swap',
    'study:script', 'astro:page-load', 'tally:mount',
  ]);
  const reduce = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (reduce) {
    assert.deepEqual(transitions, app.native ? [] : [{ animations: [], finished: true }]);
  } else {
    assert.equal(transitions.length, 1);
    assert.equal(transitions[0].error, undefined);
    for (const name of ['film', 'lesson']) {
      assert(transitions[0].animations.includes('::view-transition-group(' + name + ')'));
    }
  }
  assert.deepEqual(await page.evaluate(() => {
    previous.button.click();
    const video = document.querySelector('video');
    const heading = document.querySelector('h1');
    const live = document.querySelector('[aria-live]');
    return {
      detached: !previous.input.isConnected && !previous.button.isConnected,
      oldHandlerRemoved: previous.input.value === previous.value,
      tally: document.querySelector('#tally').value,
      sameVideo: video === previous.video, paused: video.paused, rate: video.playbackRate,
      names: [getComputedStyle(video).viewTransitionName, getComputedStyle(heading).viewTransitionName],
      announcement: [document.querySelectorAll('[aria-live]').length, live.ariaLive, live.ariaAtomic, live.textContent],
      focus: document.activeElement.id || document.activeElement.tagName,
      history: history.length, usable: !document.body.inert && document.documentElement.scrollWidth <= innerWidth,
    };
  }), {
    detached: true, oldHandlerRemoved: true, tally: '0',
    sameVideo: true, paused, rate: 1.25, names: ['film', 'lesson'],
    announcement: [1, app.native ? 'polite' : 'assertive', 'true', to + ' · Motion notes'],
    focus: hash ? 'tip' : app.native ? 'MAIN' : focused ? 'VIDEO' : 'BODY',
    history: length + (kind === 'push' ? 1 : 0), usable: true,
  });
  if (paused) assert(await page.evaluate(() => previous.video.currentTime === previous.time));
  else await page.waitForFunction(() => previous.video.currentTime > previous.time);
}

async function scroll(page, y) {
  await page.evaluate(y => {
    window.scrolled = scrollY === y;
    if (!window.scrolled) document.addEventListener('scrollend', () => { window.scrolled = true; }, { once: true });
    scrollTo(0, y);
  }, y);
  await page.waitForFunction(y => window.scrolled && scrollY === y, y);
}

async function start(page) {
  await play(page);
  await page.locator('video').evaluate(video => {
    video.playbackRate = 1.25;
    video.currentTime = 3;
  });
  await page.waitForFunction(() => document.querySelector('video').currentTime > 3);
  await page.locator('video').evaluate(video => {
    for (const type of ['pause', 'emptied', 'loadstart']) {
      video.addEventListener(type, () => window.trace.events.push('video:' + type));
    }
  });
  await edit(page);
}

async function journey(app, width, reducedMotion) {
  await visit(app, { width, reducedMotion }, async (page, requests) => {
    const capture = async when => {
      if (!app.capture) return;
      const site = app.native ? 'blood' : 'astro';
      await page.screenshot({ path: join(app.capture, [when, 'motion', site, width].join('-') + '.png'), fullPage: true });
    };
    await start(page);
    await capture('Before');
    await page.keyboard.press('Tab');
    assert(await next(page).evaluate(a => a === document.activeElement));
    await scroll(page, 72);
    await swap(page, app, '/middle/', () => page.keyboard.press('Enter'));
    assert.equal(await page.evaluate(() => scrollY), 0);
    await capture('After');
    await edit(page);
    await scroll(page, 144);
    // Change the preference without reloading or changing viewport.
    await page.emulateMedia({ reducedMotion: reducedMotion === 'reduce' ? 'no-preference' : 'reduce' });
    await swap(page, app, '/', () => page.goBack(), 'traverse');
    assert.equal(await page.evaluate(() => scrollY), 72);
    await swap(page, app, '/middle/', () => page.goForward(), 'traverse');
    assert.equal(await page.evaluate(() => scrollY), 144);
    await swap(page, app, '/turns/#tip', () => page.getByText('Next tip').click());
    assert(await page.evaluate(() => scrollY > 0 && document.activeElement.getBoundingClientRect().top < innerHeight));
    assert.equal(requests.filter(([type]) => type === 'document').length, 1);
    await edit(page);
    await remember(page);
    const beforeReload = requests.length;
    await page.getByText('Restart from the beginning').click();
    await page.waitForURL(app.origin + '/');
    await fresh(page, app, '/');
    assert.equal(requests.filter(([type]) => type === 'document').length, 2);
    assert(!requests.slice(beforeReload).some(([type]) => type === 'fetch'));
    console.log('  keyboard, playback, both motion preferences, history, fragment and reload', width);
  });
}

async function scriptFree(app, width) {
  await visit(app, { width, disabled: true, path: '/middle/' }, async (page, requests) => {
    assert.equal(await page.locator('button').isVisible(), false);
    await play(page);
    await page.getByRole('spinbutton', { name: 'Your tally' }).focus();
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.locator('#tally').inputValue(), '1');
    await page.keyboard.press('Tab');
    assert(await next(page).evaluate(a => a === document.activeElement));
    await page.keyboard.press('Enter');
    await page.waitForURL(app.origin + '/turns/');
    assert.equal(await page.locator('h1').innerText(), titles['/turns/']);
    assert.equal(await page.locator('#tally').inputValue(), '0');
    await page.keyboard.press('End');
    await until(page, () => scrollY > 0 && document.documentElement.scrollWidth <= innerWidth);
    assert.deepEqual(requests.filter(([type]) => ['script', 'fetch', 'document'].includes(type)), [
      ['document', app.origin + '/middle/'], ['document', app.origin + '/turns/'],
    ]);
    console.log('  direct visit, native controls and links without scripts', width);
  });
}

async function player(app) {
  await visit(app, { path: '/turns/' }, async page => {
    await start(page);
    await page.locator('video').focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.trace.events.includes('video:pause'));
    assert.deepEqual(await trace(page), { events: ['video:pause'], transitions: [] });
    // Activate the link without first moving focus away from the player.
    await swap(page, app, '/', () => next(page).evaluate(a => a.click()));
    console.log('  paused position retained, focus', await page.evaluate(() => document.activeElement.tagName));
  });

  const film = Promise.withResolvers();
  await visit(app, { film }, async page => {
    assert.equal(await page.evaluate(() => document.readyState), 'interactive');
    await next(page).evaluate(a => a.click());
    await page.getByRole('heading', { name: titles['/middle/'] }).waitFor();
    await page.getByRole('button', { name: 'Add one' }).waitFor();
    film.resolve();
    await page.waitForLoadState('load');
    await edit(page);
    const { events } = await trace(page);
    assert.equal(events.filter(name => name === 'astro:page-load').length, app.native ? 0 : 2);
    assert.deepEqual(events.filter(name => /^(study|tally):/.test(name)), app.native
      ? ['study:script', 'study:boot', 'tally:mount', 'tally:dispose', 'tally:mount']
      : ['study:script', 'study:boot', 'study:script', 'tally:mount']);
    console.log('  navigation before initial film load, one live handler');
  });
}

// Use the real link without a pointer move or focus prefetch. The alternate
// addresses model old bookmarks and host redirects without shipping stale URLs.
const follow = (page, href) => next(page).evaluate((a, url) => {
  a.href = url;
  a.click();
}, href);

async function redirects(app) {
  for (const href of ['/old/', '/away/', app.other + '/middle/']) {
    await visit(app, {}, async (page, requests) => {
      await start(page);
      if (href === '/old/' && !app.native) {
        await swap(page, app, '/middle/', () => follow(page, href));
        await swap(page, app, '/', () => page.goBack(), 'traverse');
        await swap(page, app, '/middle/', () => page.goForward(), 'traverse');
      } else {
        await remember(page);
        await follow(page, href);
        await page.waitForURL((href === '/old/' ? app.origin : app.other) + '/middle/');
        await fresh(page, app, '/middle/');
      }
      await edit(page);
      const visits = requests.filter(([type]) => type === 'document' || type === 'fetch')
        .map(([type, url]) => [type, new URL(url).origin === app.other ? 'other' : new URL(url).pathname]);
      const expected = [['document', '/']];
      if (href === '/old/') {
        expected.push(['fetch', href]);
        if (app.native) expected.push(['document', href], ['document', '/middle/']);
        else expected.push(['fetch', '/middle/'], ['fetch', '/'], ['fetch', '/middle/']);
      } else {
        if (href === '/away/') {
          expected.push(['fetch', href]);
          if (!app.native) expected.push(['fetch', 'other']);
          expected.push(['document', href]);
        }
        expected.push(['document', 'other']);
      }
      assert.deepEqual(visits, expected);
      console.log('  ' + visits.map(visit => visit.join(' ')).join(' → '));
    });
  }
}

// Hold a real response past cancellation. This delivery deliberately
// ignores the abort signal, as a late cache or user loader could.
async function hold(page, app, kind, action) {
  await page.evaluate(() => {
    const get = window.fetch;
    window.fetch = async (url, init) => {
      window.fetch = get;
      const response = await get(url, init);
      const body = await response.text();
      window.firstVisit = init.signal;
      await new Promise(resolve => { window.releaseVisit = resolve; });
      return new Response(body, { headers: response.headers });
    };
  });
  await action();
  await page.waitForFunction(() => !!window.releaseVisit);
  assert.deepEqual(await trace(page), {
    events: app.native ? [] : [['astro:before-preparation', kind]], transitions: [],
  });
}

async function release(page, app) {
  assert(await page.evaluate(() => window.firstVisit.aborted));
  await page.evaluate(() => window.releaseVisit());
  await frames(page);
  assert.deepEqual(await trace(page), {
    events: app.native ? [] : ['astro:after-preparation'], transitions: [],
  });
}

// The visible lesson is still the middle one. Astro fetches a replacement
// on Forward. Redweft resumes the mounted controls without a second swap.
async function resumeMiddle(page, app) {
  assert.equal(page.url(), app.origin + '/');
  assert.equal(await page.locator('h1').innerText(), titles['/middle/']);
  assert.equal(await page.evaluate(() => document.body.inert), app.native);
  if (app.native) await page.goForward();
  else await swap(page, app, '/middle/', () => page.goForward(), 'traverse');
  assert.equal(page.url(), app.origin + '/middle/');
  assert.deepEqual(await page.evaluate(() => [
    document.body.inert, previous.video === document.querySelector('video'), previous.video.paused,
  ]), [false, true, false]);
  await page.getByRole('button', { name: 'Add one' }).press('Space');
  assert.equal(await page.locator('#tally').inputValue(), app.native ? '3' : '1');
}

async function interrupted(app) {
  await visit(app, {}, async page => {
    await start(page);
    await hold(page, app, 'push', () => follow(page, '/middle/'));
    assert.equal(page.url(), app.origin + '/');
    await page.getByRole('button', { name: 'Add one' }).click();
    assert.equal(await page.locator('#tally').inputValue(), '3');
    await swap(page, app, '/turns/', () => follow(page, '/turns/'));
    await release(page, app);
    assert.equal(page.url(), app.origin + '/turns/');
    assert.equal(await page.locator('h1').innerText(), titles['/turns/']);
    await edit(page);
    await swap(page, app, '/', () => page.goBack(), 'traverse');
    console.log('  superseded response delivered after the winning swap');
  });

  await visit(app, {}, async page => {
    await start(page);
    await swap(page, app, '/middle/', () => follow(page, '/middle/'));
    await edit(page);
    await scroll(page, 144);
    await hold(page, app, 'traverse', () => page.goBack());
    await resumeMiddle(page, app);
    await release(page, app);
    assert.equal(page.url(), app.origin + '/middle/');
    assert.equal(await page.evaluate(() => scrollY), 144);
    assert.equal(await page.locator('#tally').inputValue(), app.native ? '3' : '1');
    console.log('  Forward interrupted Back, tally after one press', app.native ? 3 : 1);
  });
}

async function failed(app, status, kind, width = 320) {
  await visit(app, { width }, async (page, requests) => {
    await start(page);
    const back = kind === 'traverse';
    if (back) {
      await swap(page, app, '/middle/', () => follow(page, '/middle/'));
      await edit(page);
    }
    await remember(page);
    const entry = await page.evaluate(() => navigation.currentEntry.key);
    const url = app.origin + (back ? '/' : '/middle/');
    const before = requests.length;
    await page.route(url, route => {
      if (!route.request().isNavigationRequest()) return route.abort('failed');
      return status === 204 ? route.fulfill({ status }) : route.continue();
    });
    const response = page.waitForResponse(reply => reply.url() === url && reply.request().isNavigationRequest());
    if (back) await page.goBack();
    else await follow(page, url);
    assert.equal((await response).status(), status);
    assert.deepEqual(requests.slice(before).filter(([, path]) => path === url), [['fetch', url], ['document', url]]);
    if (status === 204) {
      await frames(page);
      assert.equal(page.url(), app.origin + '/');
      assert.deepEqual(await trace(page), {
        events: app.native ? [] : [['astro:before-preparation', kind]], transitions: [],
      });
      assert(await page.evaluate(() => previous.video === document.querySelector('video') && !previous.video.paused));
      if (back) {
        if (app.native) {
          assert(await page.evaluate(() => document.body.inert));
          const button = page.getByRole('button', { name: 'Return to this lesson' });
          if (app.capture) await page.screenshot({ path: join(app.capture, 'After-return-' + width + '.png') });
          assert(await button.evaluate(item => item === document.activeElement));
          await page.keyboard.press(width === 320 ? 'Enter' : 'Escape');
          await page.waitForURL(app.origin + '/middle/');
          assert.deepEqual(await page.evaluate(() => [
            navigation.currentEntry.key, document.body.inert, !!document.querySelector('dialog'),
            previous.video === document.querySelector('video'), previous.video.paused,
          ]), [entry, false, false, true, false]);
          await page.getByRole('button', { name: 'Add one' }).press('Space');
          assert.equal(await page.locator('#tally').inputValue(), '3');
        } else await resumeMiddle(page, app);
        console.log('  failed Back, document retry 204, recovery', app.native ? 'button' : 'Forward', width);
        return;
      }
      await page.getByRole('button', { name: 'Add one' }).click();
      assert.equal(await page.locator('#tally').inputValue(), '3');
      await swap(page, app, '/turns/', () => follow(page, '/turns/'));
    } else {
      await page.waitForURL(url);
      await fresh(page, app, back ? '/' : '/middle/');
    }
    await edit(page);
    console.log('  failed fetch, document retry', status, kind);
  });
}

async function verify(app) {
  console.log(app.native ? 'Blood' : 'Astro');
  for (const [width, motion] of [[320, 'reduce'], [1120, 'no-preference']]) {
    await journey(app, width, motion);
    await scriptFree(app, width);
  }
  await player(app);
  await redirects(app);
  await interrupted(app);
  for (const kind of ['push', 'traverse']) {
    await failed(app, 200, kind);
    await failed(app, 204, kind);
    if (kind === 'traverse') await failed(app, 204, kind, 1120);
  }
}

await compare({
  source: 'navigation', entry: 'integration.motion.main', prebuilt: process.env.MOTION_BINARY,
  target: process.argv[2],
}, async ({ work, astro, native, browser, capture }) => {
  astro();
  native();
  for (const name of ['dist', 'native']) {
    await serve(join(work, name), origins => verify({ ...origins, browser, native: name === 'native', capture }));
  }
});
