import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// Check the random part even if a tool strips the feed prefix. Never echo
// matching bytes or use a potentially contaminated path in the diagnostic.
export function guard(markers) {
  return function clean(bytes, channel) {
    if (markers.some(value => bytes.includes(value))) throw Error('Private setting in ' + channel);
  };
}

function inspectFile(clean, name, bytes) {
  clean(name, 'file name');
  clean(bytes, name);
  if (name.endsWith('.map')) {
    const map = JSON.parse(bytes);
    assert.equal(map.version, 3);
    // Decode JSON escapes in paths and sourcesContent, including indexed maps.
    clean(JSON.stringify(map), name);
  } else if (/\.(?:[cm]?js|css|html)$/i.test(name)) {
    assert.ok(!/[/#@*]\s*sourceMappingURL\s*=\s*data:/i.test(bytes), 'Unexpected inline map in ' + name);
  }
}

// Include unreferenced files, Next error pages, segment Flight data and
// diagnostic files. Check server maps too, without opening private manifests.
export function inventory({ engine, work, clean }, complete = true) {
  const next = engine === 'next';
  const output = next ? '.next' : engine === 'astro' ? 'dist' : 'native';
  const roots = next ? ['public', output] : [output];
  const files = {};
  let maps = 0, mappedPaper = false, scripts = 0, flight = 0;
  for (const root of roots) {
    const dir = join(work, root);
    if (!complete && !existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (entry.isDirectory()) continue;
      const path = join(entry.parentPath, entry.name);
      const name = relative(work, path);
      const published = engine === 'native' || /^(public|dist\/client|\.next\/static)\//.test(name);
      const response = /^\.next\/server\/(app|pages)\/.*\.(html|rsc|meta|body)$/.test(name);
      const bundle = /^(?:dist|\.next)\/server\/.*\.[cm]?js$/i.test(name);
      if (!published && !response && !bundle && !name.endsWith('.map') && !name.startsWith('.next/diagnostics/')) continue;
      assert.ok(entry.isFile(), 'Expected a regular file');
      const bytes = readFileSync(path);
      inspectFile(clean, name, bytes);
      if (published && name.endsWith('.map')) {
        maps++;
        mappedPaper ||= bytes.includes('PUBLIC_PAPER');
      }
      if (published && name.endsWith('.js') && bytes.includes('Oyster')) scripts++;
      if (response && name.endsWith('.rsc')) flight++;
      if (published || response) files[name] = createHash('sha256').update(bytes).digest('hex');
    }
  }
  if (complete) {
    assert.ok(scripts > 0, 'Missing public paper in the compiled script');
    assert.ok(engine === 'native' ? maps === 0 : mappedPaper, 'Check production browser maps for the paper module');
    if (next) assert.ok(flight > 0 && files['.next/server/app/index.rsc']);
    const page = next ? '.next/server/app/index.html' : engine === 'astro' ? 'dist/client/index.html' : 'native/index.html';
    assert.ok(files[page] && readFileSync(join(work, page), 'utf8').includes('<h1>Ebb</h1>'));
  }
  return { files, maps, flight };
}

// A null policy means that the reply must not have one.
export async function response(origin, path, status, clean, policy = path === '/api/stock' ? /no-store/ : undefined) {
  const result = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  const body = await result.text();
  clean(JSON.stringify([...result.headers]), 'HTTP headers');
  clean(body, 'HTTP response');
  assert.equal(result.status, status, path + ' returned ' + result.status);
  const cache = result.headers.get('cache-control');
  if (policy) assert.match(cache ?? '', policy, path);
  if (policy === null) assert.equal(cache, null, path);
  return body;
}

export async function visit({ browser, clean, target }, origin, {
  available, width = 320, capture, title = 'Ebb', label = 'Oyster · 3 inks', scripts = true,
}) {
  const page = await browser.newPage({
    javaScriptEnabled: scripts, viewport: { width, height: width === 320 ? 320 : 720 },
  });
  const responses = [], messages = [], errors = [];
  page.on('response', value => responses.push(value));
  page.on('console', event => messages.push(event.text()));
  page.on('pageerror', error => errors.push(error.message));
  async function scanResponses() {
    while (responses.length) {
      const item = responses.shift();
      clean(item.url(), 'request URL');
      assert.equal(new URL(item.url()).origin, origin);
      clean(JSON.stringify(await item.allHeaders()), 'browser response headers');
      clean(await item.body(), 'browser response');
    }
  }
  try {
    page.setDefaultTimeout(8000);
    await page.goto(origin);
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    if (scripts) await page.getByText(label, { exact: true }).waitFor();
    if (target === 'next' && scripts) {
      const canary = '19.3.0-canary-89d7b2b4-20261123';
      assert.equal(await page.locator('html').getAttribute('data-server-react'), canary);
      assert.equal(await page.locator('#paper').getAttribute('data-client-react'), canary);
      assert.equal(await page.locator('#paper').getAttribute('data-client-dom'), canary);
    }
    const control = scripts ? page.getByRole('button', { name: 'Check stock' }) : page.getByRole('link', { name: 'Stock data' });
    await page.keyboard.press('Tab');
    assert.ok(await control.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return el === document.activeElement && rect.top >= 0 && rect.bottom <= innerHeight;
    }));
    if (width === 320) assert.ok(await page.evaluate(() => scrollY > 0));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    clean(await page.content(), 'browser DOM');
    // Chrome discards earlier bodies on the script-free document navigation.
    await scanResponses();
    const [stock] = await Promise.all([page.waitForResponse(origin + '/api/stock'), page.keyboard.press('Enter')]);
    assert.equal(stock.status(), 200);
    assert.deepEqual(await stock.json(), { available });
    if (scripts) {
      await page.getByText(available ? 'In stock' : 'Sold out', { exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      clean(await page.content(), 'browser DOM');
    } else {
      await page.waitForURL(origin + '/api/stock');
    }
    if (capture) await page.screenshot({ fullPage: true, path: join(capture, 'After-' + target + '-' + width + '.png') });
    // Include requests initiated while showing the result. Drain this
    // finite fixture's network activity before Chrome discards the page.
    await page.waitForLoadState('networkidle');
    await scanResponses();
  } finally {
    await page.close();
    clean([...messages, ...errors].join('\n'), 'browser diagnostics');
    assert.deepEqual(errors, []);
  }
}
