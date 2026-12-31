import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { chromium } from 'playwright';
import published from './published.json' with { type: 'json' };
import proof from './proof.json' with { type: 'json' };

const note = published.path;
const launch = () => chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true,
  ignoreDefaultArgs: ['--disable-back-forward-cache'] });
const article = response => new URL(response.url()).pathname === note;
const heading = (page, title) => page.getByRole('heading', { name: title, exact: true, level: 1 });

async function shown(page, item) {
  await heading(page, item.title).waitFor();
  assert.equal(new URL(page.url()).pathname, note);
  assert.equal(await page.getByRole('main').count(), 1);
  assert.ok((await page.getByRole('article').innerText()).includes(item.body));
  const source = await page.content();
  if (item === published) {
    assert.ok(!source.includes(proof.title) && !source.includes(proof.body), 'Published document retained a proof');
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function submit(page, action, label, item) {
  const posted = page.waitForResponse(res => res.request().method() === 'POST' &&
    new URL(res.url()).pathname === '/preview/' + action + '/');
  const document = page.waitForResponse(res => article(res) && res.request().isNavigationRequest());
  await page.getByRole('button', { name: label }).press('Enter');
  const response = await posted;
  assert.equal(response.status(), 303);
  assert.equal(await response.headerValue('location'), note);
  assert.equal((await document).status(), 200);
  await shown(page, item);
  return response;
}

async function capture(page, name, view) {
  const { width } = page.viewportSize();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const scroll = await page.evaluate(() => ({ x: document.documentElement.scrollWidth, y: scrollY }));
  assert.ok(scroll.x <= width);
  if (width === 320) assert.ok(scroll.y > 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  if (process.env.STUDIES_CAPTURE_DIR) {
    const path = join(process.env.STUDIES_CAPTURE_DIR, 'draft-After-' + name + '-' + view + '-' + width + '.png');
    await page.screenshot({ path, fullPage: true });
  }
}

async function context(browser, origin, id, width, scripts = true) {
  const ctx = await browser.newContext({
    baseURL: origin, viewport: { width, height: width === 320 ? 320 : 800 },
    javaScriptEnabled: scripts, reducedMotion: 'reduce',
  });
  await ctx.addCookies([{ name: 'fixture', value: id, url: origin, httpOnly: true, sameSite: 'Lax' }]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  return page;
}

// A form submission deliberately starts a new document. A client Link must
// retain the old header and perform a fresh fetch, including after expiry.
async function follow(page, options, item, changeAccess) {
  const { native, report } = options;
  let requests = 0;
  const count = request => { if (article(request)) requests++; };
  page.on('request', count);
  await page.goto('/');
  if (!native) {
    await page.locator('html[data-client-react]').waitFor();
    const versions = await page.evaluate(() => {
      const { serverReact, clientReact } = document.documentElement.dataset;
      return [serverReact, clientReact];
    });
    assert.deepEqual(versions, Array(2).fill('19.3.0-canary-89d7b2b4-20261123'));
    report.tools.bundledReact = versions[0];
  }
  await page.evaluate(() => { window.originalHeader = document.querySelector('header'); });
  const link = page.getByRole('link', { name: 'Read the note' });
  await page.keyboard.press('Tab');
  assert.ok(await link.evaluate(element => document.activeElement === element));
  await link.hover();
  await page.waitForLoadState('networkidle');
  assert.equal(requests, 0, 'An automatic prefetch requested a previewable page');
  changeAccess?.();
  const navigation = page.waitForResponse(response => article(response) && response.request().resourceType() === 'fetch');
  await page.keyboard.press('Enter');
  const response = await navigation;
  assert.equal(response.status(), 200);
  const type = (await response.headerValue('content-type')).split(';')[0];
  assert.equal(type, native ? 'text/html' : 'text/x-component');
  const body = await response.text();
  assert.ok(body.includes(item.title), 'Client response did not carry the expected edition');
  if (item === proof) assert.ok((await response.headerValue('cache-control')).includes('no-store'));
  else assert.ok(!body.includes(proof.title) && !body.includes(proof.body));
  await shown(page, item);
  assert.ok(await page.evaluate(() => window.originalHeader === document.querySelector('header')));
  page.off('request', count);
  assert.equal(requests, 1, 'A client visit should fetch the current edition once');
  return { prefetch: 0, activated: requests, type };
}

// A fresh request must decide the edition again when a reader revisits it.
// Changing the fixture role leaves both browser cookies untouched.
async function revisit(page, options, access, direction) {
  access(205, true, 240);
  await follow(page, options, proof);
  if (direction === 'forward') await page.goBack();
  else await page.getByRole('link', { name: 'All field notes' }).press('Enter');
  await heading(page, 'Field notes').waitFor();
  await page.waitForLoadState('networkidle');
  assert.ok(!(await page.content()).includes(proof.title), 'Home retained a private edition');
  access(206, false, 240);
  let requests = 0;
  const count = request => { if (article(request)) requests++; };
  page.on('request', count);
  try {
    if (direction === 'back') await page.goBack();
    else if (direction === 'forward') await page.goForward();
    else await page.getByRole('link', { name: 'Read the note' }).press('Enter');
    await shown(page, published);
    assert.ok(requests > 0, 'Expected a fresh request on ' + direction);
    return requests;
  } finally { page.off('request', count); }
}

// Leave the entire document, then revoke access without touching cookies.
// History may restore the live DOM before making any network request.
async function restoreDocument(page, options, access, linked) {
  access(207, true, 240);
  if (linked) await follow(page, options, proof, () => {});
  else await page.goto(note);
  await shown(page, proof);
  await page.evaluate(() => {
    sessionStorage.removeItem('restored');
    addEventListener('pageshow', event => {
      if (event.persisted) sessionStorage.setItem('restored', document.documentElement.hidden ? 'hidden' : 'visible');
    }, { capture: true });
  });
  await page.goto('/');
  await heading(page, 'Field notes').waitFor();
  access(208, false, 240);
  let requests = 0;
  const count = req => { if (article(req) && req.isNavigationRequest()) requests++; };
  page.on('request', count);
  try {
    await page.evaluate(() => history.back());
    // A restored document does not fire a second load event.
    await page.waitForURL(url => url.pathname === note, { waitUntil: 'commit' });
    await page.waitForFunction(() => !document.documentElement.hidden);
    const restored = await page.evaluate(() => sessionStorage.getItem('restored'));
    const reasons = await page.evaluate(() =>
      performance.getEntriesByType('navigation')[0].notRestoredReasons?.reasons?.map(x => x.reason) ?? []);
    assert.notEqual(restored, 'visible', 'The browser restored a revoked proof before checking access');
    await shown(page, published);
    assert.ok(requests > 0, 'A document return must recheck access');
    return { restored, requests, reasons };
  } finally { page.off('request', count); }
}

async function journeys(editorBrowser, readerBrowser, options, access) {
  const { origin, identities, name, report, mode, native } = options;
  const marker = report.enable.marker;
  const editor = await context(editorBrowser, origin, identities.editor, 320);
  const reader = await context(readerBrowser, origin, identities.reader, 1280);
  const errors = [];
  for (const page of [editor, reader]) page.on('pageerror', () => errors.push('page error'));
  const cookie = async page => (await page.context().cookies(origin)).find(row => row.name === marker);
  const result = {};
  access(201, true, 240);
  const plain = await context(editorBrowser, origin, identities.editor, 320, false);
  await plain.goto('/');
  await submit(plain, 'enable', 'Preview next edition', proof);
  await plain.goto('/');
  await plain.getByRole('link', { name: 'Read the note' }).press('Enter');
  await shown(plain, proof);
  await submit(plain, 'disable', 'Close preview', published);
  await plain.context().close();
  result.withoutScripts = true;

  await Promise.all([editor.goto('/'), reader.goto('/')]);
  await capture(editor, name, 'index');
  await Promise.all([
    submit(editor, 'enable', 'Preview next edition', proof),
    follow(reader, options, published),
  ]);
  const grant = await cookie(editor);
  assert.ok(grant && !(await cookie(reader)));
  assert.equal(grant.domain, '127.0.0.1');
  assert.equal(grant.path, '/');
  assert.equal(grant.expires, -1);
  assert.equal(grant.httpOnly, true);
  assert.equal(grant.secure, native || mode === 'production');
  assert.equal(grant.sameSite, native || mode === 'dev' ? 'Lax' : 'None');
  assert.ok(await editor.evaluate(() => document.cookie === ''));
  result.sessionCookie = true;

  await Promise.all([editor.goto(note), reader.goto(note)]);
  await Promise.all([shown(editor, proof), shown(reader, published)]);
  await capture(editor, name, 'preview');
  await capture(reader, name, 'published');
  result.concurrent = true;
  result.privateLink = await follow(editor, options, proof);
  result.revisit = {};
  for (const direction of ['link', 'back', 'forward']) {
    result.revisit[direction] = await revisit(editor, options, access, direction);
  }
  result.document = {
    direct: await restoreDocument(editor, options, access, false),
    linked: await restoreDocument(editor, options, access, true),
  };
  result.deniedLink = await follow(editor, options, published, () => access(210, false, 240));
  access(239, true, 240);
  await editor.goto(note);
  await shown(editor, proof);
  result.expiredLink = await follow(editor, options, published, () => access(240, true, 240));
  assert.ok(await cookie(editor), 'Expiry must be enforced even with the cookie present');
  await editor.goto(note);
  await shown(editor, published);

  access(241, true, 300);
  await editor.goto('/');
  await submit(editor, 'enable', 'Preview next edition', proof);
  await submit(editor, 'disable', 'Close preview', published);
  assert.ok(!(await cookie(editor)));
  assert.ok((await editor.context().cookies(origin)).some(row => row.name === 'fixture'));
  result.disabledLink = await follow(editor, options, published);

  await editor.goto('/');
  await submit(editor, 'enable', 'Preview next edition', proof);
  const previous = await cookie(editor);
  const out = await submit(editor, 'sign-out', 'Sign out', published);
  assert.equal((await out.headerValues('set-cookie')).length, 2);
  assert.ok(!(await editor.context().cookies(origin)).some(row => [marker, 'fixture'].includes(row.name)));
  await editor.goBack();
  await shown(editor, published);
  await editor.goForward();
  await shown(editor, published);
  result.signedOutHistory = true;
  result.signedOutLink = await follow(editor, options, published);
  const replay = 'fixture=' + identities.editor + '; ' + marker + '=' + previous.value;
  const old = await fetch(origin + note, { headers: { cookie: replay } });
  const body = await old.text();
  assert.ok(body.includes(published.title) && !body.includes(proof.title));
  const retry = await fetch(origin + '/preview/enable/', {
    method: 'POST', redirect: 'manual', headers: { origin, cookie: replay },
  });
  assert.equal(retry.status, 403);
  await reader.reload();
  await shown(reader, published);
  assert.equal(errors.length, 0);
  return result;
}

export async function browse(options, access) {
  if (process.env.STUDIES_CAPTURE_DIR) {
    assert.ok(isAbsolute(process.env.STUDIES_CAPTURE_DIR));
    mkdirSync(process.env.STUDIES_CAPTURE_DIR, { mode: 0o700 });
  }
  const editor = await launch();
  try {
    const reader = await launch();
    try {
      options.report.tools.chrome = editor.version();
      options.report.browser = await journeys(editor, reader, options, access);
    } finally { await reader.close(); }
  } finally { await editor.close(); }
}
