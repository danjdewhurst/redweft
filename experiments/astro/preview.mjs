import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare, stopPreview } from './fixture.mjs';
import { audit } from './accessibility.mjs';

const [target, fault] = process.argv.slice(2);
// Each fault names the page and the start of the message that must find it.
const ring = 'focus {"place":9,"name":"Alder & Reed","tag":"a","ring":'; // The first stop.
const article = '/posts/marsh/rushes/', front = '/';
const faults = {
  '--contrast': ['journal.css', /$/, '\nfooter a { color: #9aa79f }', front, 'contrast'],
  '--focus': ['journal.css', /$/, '\n:focus-visible { outline: none }', front, ring + 'false,"contrast":"11.01","area":true,"seen":true}'],
  '--ring': ['journal.css', /$/, '\n:focus-visible { outline-color: transparent }', front, ring + 'false,"contrast":"1.00","area":true,"seen":true}'],
  '--faded': ['journal.css', /$/, '\n:focus-visible { opacity: 0 }', front, ring + 'true,"contrast":"4.99","area":true,"seen":false}'],
  '--flat': ['journal.css', /$/, '\n:focus-visible { transform: scale(0) }', front, ring + 'true,"contrast":"4.99","area":false,'],
  '--reflow': ['journal.css', /$/, '\nh1 { min-width: 30rem }', front, 'scrolls sideways'],
  '--scroll': ['journal.css', /$/, '\npre { overflow: clip }', article, 'code does not scroll'],
  '--wrap': ['journal.css', /$/, '\npre code { white-space: pre-wrap; overflow-wrap: anywhere }', article, 'code does not overflow'],
  '--picture': ['journal.css', /$/, '\narticle img { display: none }', article, 'picture is not visible'],
  '--lifted': ['journal.css', /$/, '\narticle img { position: relative; top: -5000px }', article, 'picture is not visible'],
  '--alt': ['posts/marsh/rushes/index.html', / alt="[^"]*"/, '', article, 'picture has no text'],
  '--code': ['posts/marsh/rushes/index.html', / tabindex="0"/, '', article, 'code block needs a mouse'],
  '--hidden': ['posts/marsh/rushes/index.html', /<p>(?=The reeds)/, '<p aria-hidden="true">', article, 'hides text'],
  '--landmark': ['index.html', /<(\/?)main>/g, '<$1div>', front, 'main'],
  '--heading': ['index.html', /<(\/?)h2>/g, '<$1h3>', front, 'skips a heading level'],
  '--name': ['index.html', /<h2>(<a href="\/posts\/ferry\/">)[^<]*/, '<h2 aria-label="The old ferry">$1', front, 'link has no name'],
  '--order': ['index.html', /<a href="\/feed.xml"/, '<a tabindex="1" href="/feed.xml"', front, 'Tab does not follow the page'],
};
if ((fault && !faults[fault]) || process.argv.length > 4) {
  console.error(`Use preview.mjs [baseline|upgrade|all] [${Object.keys(faults).join('|')}]`);
  process.exit(2);
}

// Both servers print their address when they are ready.
async function preview(work, program, args, clean, check) {
  const child = spawn(program, args, { cwd: work, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1' } });
  const exited = once(child, 'exit');
  let result, code;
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
    result = await check(origin);
  } finally {
    code = await stopPreview(child, exited);
  }
  if (clean) assert.equal(code, 0, 'The preview did not stop cleanly');
  return result;
}

// What a visitor and a crawler get for each kind of address, on each side.
const types = {
  Astro: { html: 'text/html', css: 'text/css', xml: 'text/xml', json: 'application/json' },
  Blood: { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', xml: 'application/xml', json: 'application/json' },
};
async function replies(origin, side) {
  const expect = async (path, kind, status = 200) => {
    // Astro has no type and no journal page for an address without its last slash.
    const bare = side === 'Astro' && kind === undefined;
    const cache = side === 'Blood' ? 'no-store' : status === 200 ? 'no-cache' : null;
    for (const method of ['GET', 'HEAD']) {
      const reply = await fetch(origin + path, { method, redirect: 'manual', signal: AbortSignal.timeout(8000) });
      assert.deepEqual([reply.status, reply.headers.get('content-type'), reply.headers.get('cache-control')],
        [status, bare ? null : types[side][kind ?? 'html'], cache], `${side} ${method} ${path}`);
      const body = await reply.text();
      if (method === 'GET') assert.equal(body.includes('<h1>Page not found</h1>'), status === 404 && !bare, `${side} ${path} journal page`);
    }
  };
  for (const path of ['/', '/posts/marsh/rushes/', '/posts/marsh/reeds/']) await expect(path, 'html');
  await expect('/journal.css', 'css');
  for (const path of ['/feed.xml', '/sitemap-0.xml']) await expect(path, 'xml');
  await expect('/search.json', 'json');
  for (const path of ['/posts/nowhere/', '/posts/nest/']) await expect(path, 'html', 404);
  await expect('/posts/ferry', undefined, 404);
}

// The Blood preview must refuse other methods and another Host, as the README says.
async function refusals(origin) {
  const send = async options => {
    const [reply] = await once(request(origin + '/', { ...options, signal: AbortSignal.timeout(8000) }).end(), 'response');
    reply.resume();
    return [reply.statusCode, reply.headers.allow];
  };
  assert.deepEqual(await send({ method: 'POST', headers: { Origin: origin } }), [405, 'GET, HEAD']);
  assert.deepEqual(await send({ headers: { Host: 'journal.invalid' } }), [403, undefined]);
}

async function visit(browser, origin, width, scripts, side, capture) {
  const label = `${side} ${width} px, scripts ${scripts ? 'on' : 'off'}`;
  const context = await browser.newContext({ viewport: { width, height: 580 }, javaScriptEnabled: scripts, baseURL: origin });
  try {
    const page = await context.newPage(), problems = [], seen = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => problems.push(error.message));
    page.on('requestfailed', request => problems.push(request.url()));
    page.on('response', reply => { if (reply.status() >= 400 && !reply.url().endsWith('/posts/nowhere/')) problems.push(reply.status() + ' ' + reply.url()); });
    const check = async (path, heading, restored = false) => {
      await page.waitForURL(origin + path);
      await page.waitForLoadState();
      assert.equal(await page.locator('h1').innerText(), heading, label);
      const pictures = heading === 'Rushes & ripples' || heading === 'The old ferry' ? 1 : 0, code = heading === 'Rushes & ripples' ? 1 : 0;
      seen.push([path, await audit(page, `${label} ${path}`, { restored, pictures, code })]);
      if (capture && scripts && path === '/posts/nowhere/') await page.screenshot({ path: join(capture, `After-journal-missing-${width}.png`), fullPage: true });
    };
    const enter = async name => {
      const link = page.getByRole('link', { name, exact: true });
      await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
      for (let i = 0; i < 30 && !await link.evaluate(node => node === document.activeElement); i++) await page.keyboard.press('Tab');
      assert(await link.evaluate(node => node === document.activeElement), `${label} Tab does not reach ${name}`);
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
    await check('/tags/water/', 'Water notes', true);
    // A moved page opens the new one, and Back does not return to the old address.
    await page.goto('/posts/marsh/reeds/', { waitUntil: 'commit' });
    await check('/posts/marsh/rushes/', 'Rushes & ripples');
    await page.goBack();
    await check('/tags/water/', 'Water notes', true);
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

const run = compare({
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
    await preview(work, program, args, side === 'Blood', async origin => {
      const pages = {};
      for (const width of [320, 1024]) {
        for (const scripts of [true, false]) pages[`${width} ${scripts}`] = await visit(browser, origin, width, scripts, side, side === 'Blood' ? capture : undefined);
      }
      if (side === 'Blood') await refusals(origin);
      await replies(origin, side);
      results[side] = pages;
    });
  }
  // The same page must give assistive technology the same content on both sides.
  assert.deepEqual(results.Blood, results.Astro, pin + ' pages');
  console.log(`  ${pin} · 2 widths, scripts on and off · 5 pages, 1 moved and 1 missing address · matched`);
});
if (fault) {
  // Exit 1 when the right check finds the fault on the right page of the Blood build. Another failure exits 3.
  const error = await run.then(() => undefined, caught => caught);
  const expected = `Blood 320 px, scripts on ${faults[fault][3]} ${faults[fault][4]}`;
  const found = error?.message.startsWith(expected);
  console.error(!error ? 'No check found the fault' : found ? 'Found: ' + error.message.split('\n')[0] : error);
  process.exit(!error ? 0 : found ? 1 : 3);
}
await run;
