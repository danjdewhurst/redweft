// Optional browser check. Only the temporary copy receives edits.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { chromium } = require('playwright-core');

const binary = process.argv[2];
assert(binary, 'usage: node tests/press-dev.cjs ./build/press');
const timeout = 15000;
const oldPath = '/editions/low-water/';

// A poll must see the intended invalid run, never a transient empty file.
function save(file, text) {
  fs.writeFileSync(file + '.next', text);
  fs.renameSync(file + '.next', file);
}

async function run(browser, baseURL, src, server) {
  const context = await browser.newContext({ baseURL });
  context.setDefaultTimeout(timeout);
  const home = await context.newPage();
  const detail = await context.newPage();
  const manual = await browser.newPage({ baseURL, javaScriptEnabled: false });
  manual.setDefaultTimeout(timeout);
  const visible = (page, selector, hasText) =>
    page.locator(selector).filter({ hasText }).waitFor({ state: 'visible' });
  await home.goto('/');
  await detail.goto(oldPath);
  await manual.goto(oldPath);
  await visible(detail, '.detail p', 'falling tide');
  await visible(home, '.feature .title', 'Low Water');

  const manifest = path.join(src, 'public.json');
  const list = fs.readFileSync(manifest, 'utf8');
  const essay = path.join(src, 'pages/editions/low-water.md');
  const original = fs.readFileSync(essay, 'utf8');
  const edit = original.replace('falling tide', 'running tide');
  assert.equal(Buffer.byteLength(edit), Buffer.byteLength(original));
  save(essay, edit);
  await visible(detail, '.detail p', 'running tide');

  // Wait for the server to reject this edit before checking fresh and open pages.
  const corrected = edit.replace('title: Low Water', 'title: Ebb Tide');
  const diagnostic = once(createInterface({ input: server.stderr }), 'line', { signal: AbortSignal.timeout(timeout) });
  save(essay, corrected.replace('run: 35', 'run: -1'));
  const [message] = await diagnostic;
  assert.match(message, /Set run to a positive integer/);
  await visible(detail, '.detail h1', 'Low Water');
  assert.equal((await manual.reload()).status(), 200);
  await visible(manual, '.detail h1', 'Low Water');
  await visible(manual, '.detail p', 'running tide');
  save(essay, corrected);
  await visible(detail, '.detail h1', 'Ebb Tide');
  await visible(home, '.feature .title', 'Ebb Tide');
  assert.equal(await manual.locator('.detail h1').innerText(), 'Low Water');
  await manual.reload();
  await visible(manual, '.detail h1', 'Ebb Tide');

  const missing = detail.waitForResponse(r => r.request().isNavigationRequest() &&
    r.url() === new URL(oldPath, baseURL).href && r.status() === 404);
  const moved = path.join(src, 'pages/ebb.md');
  fs.renameSync(essay, moved);
  save(manifest, list.replace('editions/low-water.md', 'ebb.md'));
  await missing;
  await visible(detail, 'h1', 'Page not found');
  await home.locator('.feature a[href="/ebb/"]').click();
  await visible(home, '.detail h1', 'Ebb Tide');
  fs.renameSync(moved, essay);
  save(manifest, list);
  await visible(detail, '.detail h1', 'Ebb Tide');
  assert.equal(detail.url(), new URL(oldPath, baseURL).href);
  fs.appendFileSync(path.join(src, 'assets/press.css'), '\n.detail h1 { color: rgb(17, 83, 129); }\n');
  await detail.waitForFunction(() =>
    getComputedStyle(document.querySelector('.detail h1')).color === 'rgb(17, 83, 129)');

  await home.goto('/editions/');
  assert.equal(await home.locator('.ink-comparison').count(), 0);
  save(manifest, JSON.stringify({ ...JSON.parse(list), compare_inks: true }));
  await home.getByRole('button', { name: 'Compare inks' }).click();
  await visible(home, '.prints .inks', 'Yellow ochre');
  save(essay, '---\ndraft: true\n---\nUnpublished');
  await home.waitForFunction(() => document.querySelectorAll('.prints a').length === 1);
  assert.equal(await home.locator('.ink-comparison').count(), 0);
  assert.equal(await home.locator('.prints .title').innerText(), 'Night Ferry');
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'press-dev-'));
  let server, browser;
  try {
    const src = path.join(root, 'examples/press');
    fs.mkdirSync(src, { recursive: true });
    for (const name of ['public.json', 'pages', 'assets']) {
      fs.cpSync(path.join(__dirname, '../examples/press', name), path.join(src, name), {
        recursive: true,
        filter: file => !fs.lstatSync(file).isSymbolicLink(),
      });
    }
    server = spawn(path.resolve(binary), ['dev'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    const [line] = await Promise.race([
      once(createInterface({ input: server.stdout }), 'line', { signal: AbortSignal.timeout(timeout) }),
      once(server, 'exit').then(() => { throw Error('Press exited before startup'); }),
    ]);
    const baseURL = line;
    assert.match(baseURL, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
    await run(browser, baseURL, src, server);
    console.log('Passed local Press refresh, recovery, rename and manual reload');
  } finally {
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const exit = once(server, 'exit');
      server.kill();
      const force = setTimeout(() => server.kill('SIGKILL'), 3000);
      await exit.finally(() => clearTimeout(force));
    }
    await browser?.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
