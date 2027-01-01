import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare, stopPreview } from './fixture.mjs';
import { audit } from './accessibility.mjs';

const [target, fault] = process.argv.slice(2);
const faults = {
  '--contrast': ['journal.css', /$/, '\nfooter a { color: #9aa79f }'],
  '--focus': ['journal.css', /$/, '\n:focus-visible { outline: none }'],
  '--reflow': ['journal.css', /$/, '\nh1 { min-width: 30rem }'],
  '--alt': ['posts/marsh/rushes/index.html', / alt="[^"]*"/, ''],
  '--code': ['posts/marsh/rushes/index.html', / tabindex="0"/, ''],
  '--landmark': ['index.html', /<(\/?)main>/g, '<$1div>'],
  '--heading': ['index.html', /<(\/?)h2>/g, '<$1h3>'],
  '--name': ['index.html', /(<a href="\/posts\/ferry\/">)[^<]*/, '$1'],
};
if ((fault && !faults[fault]) || process.argv.length > 4) {
  console.error(`Use preview.mjs [baseline|upgrade|all] [${Object.keys(faults).join('|')}]`);
  process.exit(2);
}

// Both servers print their address when they are ready.
async function preview(work, program, args, check) {
  const child = spawn(program, args, { cwd: work, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1' } });
  const exited = once(child, 'exit');
  try {
    const origin = await Promise.race([
      (async () => {
        let text = '';
        for await (const chunk of child.stdout.iterator({ destroyOnReturn: false })) {
          text += chunk;
          const found = text.match(/http:\/\/127\.0\.0\.1:\d+(?=\/)/);
          if (found) return found[0];
        }
        throw new Error('The preview stopped: ' + text);
      })(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('The preview did not start')), 15000).unref()),
    ]);
    child.stdout.resume();
    return await check(origin);
  } finally {
    await stopPreview(child, exited);
  }
}

// What a visitor and a crawler get for each kind of address.
async function replies(origin) {
  const found = {};
  for (const path of ['/', '/posts/marsh/rushes/', '/posts/marsh/reeds/', '/journal.css', '/feed.xml', '/search.json', '/sitemap-0.xml',
    '/posts/nowhere/', '/posts/nest/', '/posts/ferry']) {
    const get = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
    const body = await get.text();
    const head = await fetch(origin + path, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(8000) });
    assert.deepEqual([head.status, head.headers.get('content-type')], [get.status, get.headers.get('content-type')], 'HEAD ' + path);
    found[path] = { status: get.status, type: get.headers.get('content-type'), cache: get.headers.get('cache-control'), page: body.includes('<h1>Page not found</h1>') };
  }
  for (const path of Object.keys(found)) {
    const missing = ['/posts/nowhere/', '/posts/nest/', '/posts/ferry'].includes(path);
    assert.equal(found[path].status, missing ? 404 : 200, path);
  }
  for (const path of ['/posts/nowhere/', '/posts/nest/']) assert(found[path].page, path + ' has no journal page');
  return found;
}

async function visit(browser, origin, width, scripts, side, capture) {
  const label = `${side} ${width} px, scripts ${scripts ? 'on' : 'off'}`;
  const context = await browser.newContext({ viewport: { width, height: 580 }, javaScriptEnabled: scripts, baseURL: origin });
  try {
    const page = await context.newPage(), problems = [], seen = {};
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => problems.push(error.message));
    page.on('requestfailed', request => problems.push(request.url()));
    page.on('response', reply => { if (reply.status() >= 400 && !reply.url().endsWith('/posts/nowhere/')) problems.push(reply.status() + ' ' + reply.url()); });
    const check = async (path, heading) => {
      await page.waitForURL(origin + path);
      await page.waitForLoadState();
      assert.equal(await page.locator('h1').innerText(), heading, label);
      seen[path] = await audit(page, `${label} ${path}`);
      if (capture && scripts && path === '/posts/nowhere/') await page.screenshot({ path: join(capture, `After-journal-missing-${width}.png`), fullPage: true });
    };
    const enter = async name => {
      const link = page.getByRole('link', { name, exact: true });
      await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
      for (let i = 0; i < 30 && !await link.evaluate(node => node === document.activeElement); i++) await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
    };
    await page.goto('/');
    await check('/', 'Field journal');
    await enter('Rushes & ripples');
    await check('/posts/marsh/rushes/', 'Rushes & ripples');
    await enter('water notes');
    await check('/tags/water/', 'Water notes');
    await enter('The old ferry');
    await check('/posts/ferry/', 'The old ferry');
    await page.goBack();
    await check('/tags/water/', 'Water notes');
    // A moved page opens the new one, and Back does not return to the old address.
    await page.goto('/posts/marsh/reeds/', { waitUntil: 'commit' });
    await check('/posts/marsh/rushes/', 'Rushes & ripples');
    await page.goBack();
    await check('/tags/water/', 'Water notes');
    const missing = await page.goto('/posts/nowhere/');
    assert.equal(missing.status(), 404, label);
    await check('/posts/nowhere/', 'Page not found');
    await enter('field journal');
    await check('/', 'Field journal');
    assert.deepEqual(problems, [], label);
    return seen;
  } finally {
    await context.close();
  }
}

await compare({
  source: 'journal', entry: 'integration.journal.main', prebuilt: process.env.JOURNAL_BINARY, target,
}, async ({ pin, work, browser, binary, astro, native, capture }) => {
  astro();
  native();
  if (fault) {
    const [name, pattern, text] = faults[fault], path = join(work, 'native', name);
    const old = readFileSync(path, 'utf8'), damaged = old.replace(pattern, text);
    assert.notEqual(damaged, old, 'The fault changed nothing');
    writeFileSync(path, damaged);
  }
  const results = {};
  // Without `--ignore-lock` Astro starts a daemon when a coding agent runs this script.
  for (const [side, program, args] of [
    ['Astro', process.execPath, ['node_modules/astro/bin/astro.mjs', 'preview', '--host', '127.0.0.1', '--ignore-lock']],
    ['Blood', binary, ['serve']],
  ]) {
    await preview(work, program, args, async origin => {
      const pages = {};
      for (const width of [320, 1024]) {
        for (const scripts of [true, false]) pages[`${width} ${scripts}`] = await visit(browser, origin, width, scripts, side, side === 'Blood' ? capture : undefined);
      }
      results[side] = { pages, replies: await replies(origin) };
    });
  }
  // The same page must give assistive technology the same content on both sides.
  assert.deepEqual(results.Blood.pages, results.Astro.pages, pin + ' pages');
  for (const path of Object.keys(results.Astro.replies)) {
    console.log(`  ${path} · ` + Object.entries(results).map(([side, { replies: { [path]: reply } }]) =>
      `${side} ${reply.status} ${reply.type ?? 'no type'}, ${reply.cache ?? 'no cache rule'}`).join(' · '));
  }
  console.log(`  ${pin} · 2 widths, scripts on and off · 5 pages, 1 moved and 1 missing address · matched`);
});
