import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function serve(handler, run) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await run('http://127.0.0.1:' + server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.txt': 'text/plain',
};

// A computed font-family still names the requested font when it fails.
// Ask Chrome which fonts actually painted the heading and the two cuts.
export async function rendered(page, schedule, within = '') {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const { root } = await session.send('DOM.getDocument');
    const result = [];
    for (const selector of schedule ? ['h1', 'time', 'li:last-child time'] : ['h1']) {
      const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: within + selector });
      const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
      assert(fonts.length && fonts.every(font => font.glyphCount > 0), selector);
      result.push(...fonts.map(font => font.postScriptName));
    }
    return result;
  } finally {
    await session.detach();
  }
}

async function layout(page) {
  return page.evaluate(() => {
    const boxes = [...document.querySelectorAll('header, h1, li, article p, footer')].map(el => {
      const { top, height } = el.getBoundingClientRect();
      return [top, height];
    });
    return {
      boxes, status: document.fonts.status, overflow: document.documentElement.scrollWidth - innerWidth,
      shift: window.shifts?.reduce((sum, n) => sum + n, 0),
      fonts: [...document.fonts].map(font => ({
        family: font.family, weight: font.weight, style: font.style, status: font.status,
        range: font.unicodeRange, display: font.display,
        metrics: [font.sizeAdjust, font.ascentOverride, font.descentOverride, font.lineGapOverride]
          .map(value => Math.round(parseFloat(value) * 100) / 100),
      })),
    };
  });
}

function checkFaces(fonts, pin, schedule, mode) {
  const expected = mode === 'failed' ? 'error' : 'loaded';
  const files = fonts.filter(face => !/fallback/i.test(face.family));
  const inter = files.filter(face => face.weight === '100 900');
  const dial = files.filter(face => face.weight !== '100 900');
  assert(files.every(face => face.display === 'swap'));
  assert.deepEqual(inter.map(face => [face.range, face.style, face.status]).sort(),
    [['U+0-FF', 'normal', expected], ['U+100-17F', 'normal', schedule ? 'unloaded' : expected]]);
  assert.deepEqual(dial.map(face => [face.weight, face.style, face.status]).sort(),
    schedule ? [['400', 'normal', expected], ['700', 'italic', expected]] : []);
  const fallback = fonts.filter(face => /fallback/i.test(face.family));
  const astro = pin === 'baseline' || pin === 'upgrade';
  assert.equal(fallback.length, astro || (pin === 'native' && schedule) ? 2 : 1);
  for (const face of fallback) {
    assert.equal(face.weight, astro ? (pin === 'baseline' ? '100 900' : '100 500') : 'normal');
    if (mode === 'unadjusted') assert(Number.isNaN(face.metrics[1]));
    else assert.deepEqual(face.metrics, face.family.includes('dial') ? [100, 85, 15, 0] : [107.12, 90.44, 22.52, 0]);
    if (pin === 'native' && ['slow', 'failed'].includes(mode)) assert.equal(face.status, 'loaded');
  }
  return fallback[0].status;
}

async function checkTypography(page, pin, schedule, failed) {
  const styles = await page.evaluate(({ schedule, failed }) => {
    // Probe the actual advance at two axis settings. Restore the original
    // declarations before screenshots, keyboard interaction or navigation.
    function measure(node, property, value) {
      const prior = node.style[property];
      node.style[property] = value;
      const range = document.createRange();
      range.selectNodeContents(node);
      const width = range.getBoundingClientRect().width;
      node.style[property] = prior;
      return width;
    }
    const title = document.querySelector('h1');
    const sample = {
      body: document.body.className, weight: getComputedStyle(title).fontWeight,
      variable: getComputedStyle(document.body).getPropertyValue('--station'),
    };
    if (!failed) sample.weightDelta = measure(title, 'fontWeight', '900') - measure(title, 'fontWeight', '100');
    if (schedule) {
      const time = document.querySelector('time');
      const last = document.querySelector('li:last-child time');
      sample.clock = time.className;
      sample.axes = getComputedStyle(time).fontVariationSettings;
      sample.cut = [getComputedStyle(last).fontStyle, getComputedStyle(last).fontWeight];
      sample.copyWeight = getComputedStyle(document.querySelector('li p')).fontWeight;
      if (!failed) {
        sample.ratio = measure(time, 'fontVariationSettings', '"wdth" 80') /
          measure(time, 'fontVariationSettings', '"wdth" 100');
      }
    }
    return sample;
  }, { schedule, failed });
  assert.equal(styles.weight, '780');
  if (!failed) assert(Math.abs(styles.weightDelta) > 1, 'weight must affect advances');
  if (pin === 'native') assert.equal(styles.body, 'rw-font-station');
  else if (pin === 'next') assert.match(styles.body, /_className$/);
  else assert.match(styles.variable, /Inter-/);
  if (!schedule) return;
  if (pin === 'native') assert.equal(styles.clock, 'rw-font-dial');
  if (pin === 'next') assert.match(styles.clock, /_className$/);
  assert.deepEqual(styles.cut, ['italic', '700']);
  assert.equal(styles.copyWeight, '375');
  assert.equal(styles.axes, '"wdth" 80');
  if (!failed) assert(Math.abs(styles.ratio - 0.8) < 0.01, 'width axis should contract the numerals');
}

async function navigate(page, origin, route) {
  const schedule = route === '/';
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').innerText(), schedule ? 'Show notes' : 'Schedule');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').innerText(), 'Back to top');
  assert(await page.evaluate(() => scrollY > 0));
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + route + '#top');
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').innerText(), schedule ? 'Show notes' : 'Schedule');
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + (schedule ? '/notes/' : '/'));
  await page.evaluate(() => document.fonts.ready.then(() => true));
  assert.equal(await page.locator('h1').innerText(), schedule ? 'Chœur du port' : 'On air');
}

async function observe(browser, pin, { files, urls }, shows, route, width, mode) {
  const schedule = route === '/';
  const expected = schedule ? ['latin', 'dial', 'dial-italic'] : ['latin', 'latin-ext'];
  const javascript = mode !== 'scripts-off';
  const failed = mode === 'failed';
  const slow = failed || mode === 'slow' || mode === 'unadjusted';
  const page = await browser.newPage({ javaScriptEnabled: javascript, viewport: { width, height: 380 } });
  const gate = Promise.withResolvers();
  const transfers = [];
  const requests = [];
  const errors = [];
  const output = { route, width, mode };
  if (!slow) gate.resolve();

  // Do not intercept requests with Playwright. Routing disables the HTTP
  // cache and would invalidate the second visit's transfer count.
  async function respond(req, res) {
    if (req.url === '/favicon.ico') return res.writeHead(204).end();
    const path = req.url.endsWith('/') ? req.url + 'index.html' : req.url;
    let bytes = files.get(path);
    if (!bytes) {
      errors.push(path);
      return res.writeHead(404).end();
    }
    const font = path.endsWith('.woff2');
    if (font) {
      transfers.push(path);
      await gate.promise;
      if (failed) return res.writeHead(404).end();
    } else if (mode === 'unadjusted' && path.endsWith('.css')) {
      // Same export in a fresh context, with only metric overrides removed.
      bytes = bytes.toString().replace(/(?:size-adjust|ascent-override|descent-override|line-gap-override):[^;]+;/g, '');
    }
    res.writeHead(200, {
      'Content-Type': types[extname(path)] ?? 'application/octet-stream',
      'Cache-Control': font ? 'public,max-age=31536000,immutable' : 'no-store',
    }).end(bytes);
  }

  try {
    await serve(respond, async origin => {
      page.context().on('request', req => {
        const url = new URL(req.url());
        if (url.origin !== origin) errors.push(url.href);
        if (req.resourceType() === 'font') requests.push(url.pathname);
      });
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (!['error', 'warning'].includes(message.type())) return;
        if (failed && message.text().includes('404') && message.location().url.endsWith('.woff2')) return;
        errors.push(message.text());
      });
      if (javascript) await page.addInitScript(() => {
        window.shifts = [];
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.shifts.push(entry.value);
        }).observe({ type: 'layout-shift', buffered: true });
      });
      const address = origin + route;
      const response = await page.goto(address, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200);
      assert.equal(page.url(), address);
      assert.equal(await page.title(), (schedule ? 'On air' : 'Show notes') + ' | Tide FM');
      assert.equal(await page.locator('h1').innerText(), schedule ? 'On air' : 'Chœur du port');
      assert.equal(await page.locator('nextjs-portal, vite-error-overlay').count(), 0);
      const links = await page.locator('link[rel=preload][as=font]').evaluateAll(elements =>
        elements.map(link => [new URL(link.href).pathname, link.crossOrigin, link.type]));
      const preload = schedule ? ['latin', 'dial', ...(pin === 'next' ? ['dial-italic'] : [])] : ['latin'];
      assert.deepEqual(links.sort(), preload.map(name => [urls[name], 'anonymous', 'font/woff2']).sort());
      let before;
      if (slow) {
        await delay(500);
        before = await layout(page);
        assert.equal(before.status, 'loading');
        assert.equal(before.overflow, 0);
        output.fallback = await rendered(page, schedule);
        assert(output.fallback.every(name => !/Inter|TideDial/.test(name)));
        if (pin === 'native') {
          assert.deepEqual(output.fallback, schedule ?
            ['LiberationSans', 'DejaVuSansMono', 'DejaVuSansMono'] : ['LiberationSans']);
        }
        gate.resolve();
      }
      await page.waitForLoadState('load');
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await delay(100);
      const after = await layout(page);
      assert.equal(after.overflow, 0);
      assert.equal(after.status, 'loaded');
      const metricsFace = checkFaces(after.fonts, pin, schedule, mode);
      const actual = await rendered(page, schedule);
      assert.deepEqual(actual, failed ? output.fallback :
        schedule ? ['Inter-Regular', 'TideDial-Regular', 'TideDial-BoldItalic'] : ['Inter-Regular']);
      if (slow) {
        // A fast response can finish before Chrome tries the local face.
        output.metricsFace = metricsFace;
        output.shift = Number(after.shift.toFixed(9));
        output.stableBlocks = JSON.stringify(after.boxes) === JSON.stringify(before.boxes);
        assert(after.shift < 0.01, 'unexpected layout shift ' + after.shift);
        if (mode !== 'unadjusted') assert.deepEqual(after.boxes, before.boxes);
        if (failed) assert.equal(after.shift, 0);
      }
      assert.deepEqual(transfers.slice().sort(), expected.map(name => urls[name]).sort());
      assert.deepEqual(requests.slice().sort(), transfers.slice().sort());
      output.requests = expected;
      output.preloads = preload;
      if (schedule) {
        assert.deepEqual(await page.locator('time').allTextContents(), shows.map(show => show.time));
        assert.deepEqual(await page.locator('li h2').allTextContents(), shows.map(show => show.title));
        assert.deepEqual(await page.locator('li p').allTextContents(), shows.map(show => show.detail));
      }
      await checkTypography(page, pin, schedule, failed);
      if (process.env.CAPTURE_DIR && (!javascript || failed)) {
        const name = 'After-' + (failed ? 'failed-' : '') + (schedule ? 'schedule' : 'notes') + '-' + width + '.png';
        await page.screenshot({ path: join(process.env.CAPTURE_DIR, pin, name), fullPage: true });
      }
      if (!javascript || mode === 'slow') {
        await navigate(page, origin, route);
        assert.deepEqual(transfers.slice().sort(), Object.values(urls).sort(), 'one transfer per font across visits');
        output.transfersAcrossPages = transfers.length;
      }
      assert.deepEqual(errors, []);
    });
  } finally {
    gate.resolve();
    await page.close();
  }
  return output;
}

export async function visit(browser, pin, generated, shows, edited = false) {
  const results = [];
  for (const route of ['/', '/notes/']) {
    for (const width of edited ? [320] : [320, 1120]) {
      const modes = edited ? ['edited'] : ['slow', 'failed', 'scripts-off'];
      if (!edited && pin === 'native') modes.push('unadjusted');
      for (const mode of modes) {
        try {
          results.push(await observe(browser, pin, generated, shows, route, width, mode));
        } catch (cause) {
          throw new Error(`${pin} ${route} ${width}px ${mode}`, { cause });
        }
      }
    }
  }
  if (!edited && pin === 'native') {
    const worst = mode => Math.max(...results.filter(row => row.mode === mode).map(row => row.shift));
    assert(worst('slow') < worst('unadjusted'), 'metric overrides must reduce the worst observed shift');
  }
  return results;
}
