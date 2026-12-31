import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { stopPreview } from '../fixture.mjs';

const files = new Map([['/', 'index.html'], ['/visit/', 'visit/index.html'], ['/visit.css', 'visit.css']]);

// The static tests and the explicit native refresh share a file-only host.
// Swap its selected directory only after a successful build.
export async function openFiles(browser, directory, width) {
  const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width, height: width === 320 ? 260 : 520 } });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.origin === 'https://visits.invalid' && files.get(url.pathname);
    return file ? route.fulfill({ path: join(directory(), file) }) : route.abort();
  });
  return page;
}

export async function publication({ work, browser, capture }, dir, title, phase) {
  for (const width of [320, 980]) {
    const page = await openFiles(browser, () => join(work, dir), width);
    try {
      await page.goto('https://visits.invalid/');
      await page.getByRole('heading', { name: title }).waitFor();
      await page.keyboard.press('Tab');
      assert.ok(await page.getByRole('link', { name: 'Plan a visit' }).evaluate(el => el === document.activeElement));
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { name: 'Opening hours' }).waitFor();
      await page.getByText('10:00 – 16:00').waitFor();
      await page.keyboard.press('Tab');
      assert.ok(await page.getByRole('link', { name: title }).evaluate(el => el === document.activeElement));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await page.locator('dd').evaluate(el => getComputedStyle(el).color), 'rgb(151, 53, 16)');
      if (capture && title === 'Salt Museum') {
        await page.screenshot({ fullPage: true, path: join(capture, phase + '-hours-' + width + '.png') });
      }
      if (width === 320) {
        await page.locator('p').scrollIntoViewIfNeeded();
        assert.ok(await page.evaluate(() => scrollY > 0));
      }
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { name: title }).waitFor();
    } finally {
      await page.close();
    }
  }
}

export async function development({ work, browser }, change) {
  // Astro prints its address just once. Finish creating the page before
  // starting the server so no stdout line can pass an absent listener.
  const page = await browser.newPage({ viewport: { width: 320, height: 360 } });
  try { await watch(work, page, change); } finally { await page.close(); }
}

async function watch(work, page, change) {
  const child = spawn(process.execPath, ['dev.mjs'], { cwd: work, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'inherit'] });
  const exit = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  try {
    const [url] = await Promise.race([
      once(lines, 'line', { signal: AbortSignal.timeout(15000) }),
      exit.then(() => { throw new Error('Astro development server stopped'); }),
    ]);
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    page.setDefaultTimeout(15000);
    const ready = Promise.withResolvers();
    page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
      if (String(payload).includes('"connected"')) ready.resolve();
    }));
    const response = await page.goto(url + '/visit/');
    assert.equal(response.status(), 200);
    await page.getByText('10:00 – 16:00').waitFor();
    const timer = setTimeout(() => ready.reject(new Error('Missing Vite connection')), 15000);
    try { await ready.promise; } finally { clearTimeout(timer); }
    change();
    await page.getByText('11:00 – 17:00').waitFor();
    const events = readFileSync(join(work, '.hours.log'), 'utf8').trim().split('\n');
    assert.deepEqual(events.slice(0, 3), ['configure dev', 'routes', 'server']);
    assert.ok(events.includes('refresh') && !events.includes('complete'));
  } finally {
    lines.close();
    // Vite also handles SIGTERM. Its closeServerAndExit sets 128 + SIGTERM
    // after closing the server. An unhandled signal has a null exit code.
    const code = await stopPreview(child, exit);
    assert.ok(code === 0 || code === 143, 'Astro did not stop cleanly');
  }
}
