// The live Blood and App Router comparison is in experiments/next/streaming.mjs.
// This loopback peer can stop between bytes and send invalid or late records.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { chromium } = require('playwright-core');

const script = readFileSync(process.argv[2], 'utf8');
const type = 'application/x-redweft-stream-v1; charset=utf-8';
const documentHtml = (title, body = '') => '<!doctype html><html data-redweft-navigation="press">' +
  '<head><title>' + title + '</title><link rel="icon" href="data:,"><script defer src="/navigation.js"></script></head>' +
  '<body data-redweft-layout="press"><label>Notes <input></label><a href="/">Catalogue</a>' +
  '<main data-redweft-outlet="page"><h1>' + title + '</h1>' + body + '</main>' +
  '<dialog data-redweft-outlet="detail"></dialog></body></html>';
const line = value => JSON.stringify(value) + '\n';
const shell = (title, count = 3, links = '') => line(documentHtml(title, links + '<div data-redweft-stream>' +
  Array.from({ length: count }, (_, i) => '<div data-redweft-slot="' + i + '" role="status">Pending ' + i + '</div>').join('') +
  '</div><footer id="end">After the stream</footer>'));
const ready = (index, html) => line({ index, html: '<div data-redweft-ready>' + html + '</div>' });
const error = index => line({ index, html: '<div data-redweft-error role="alert">Stock unavailable</div>' });

async function bounded(promise, message) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), 5000);
    })]);
  } finally { clearTimeout(timer); }
}

const waiting = new Map();
function hold(path, status = 200, contentType = type) {
  const { promise, resolve } = Promise.withResolvers();
  waiting.set(path, (request, reply) => {
    const closed = once(reply, 'close').then(() => reply.writableEnded);
    reply.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
    reply.flushHeaders();
    resolve({ request, reply, closed });
  });
  return () => bounded(promise, 'No fetch for ' + path);
}

const server = createServer((request, reply) => {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  if (path === '/navigation.js') return reply.writeHead(200, { 'Content-Type': 'text/javascript' }).end(script);
  const respond = waiting.get(path);
  if (respond) {
    waiting.delete(path);
    return respond(request, reply);
  }
  if (path === '/empty') return reply.writeHead(204).end();
  if (path === '/download') {
    return reply.writeHead(200, { 'Content-Disposition': 'attachment; filename="proof.txt"' }).end('Proof');
  }
  reply.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  reply.end(documentHtml(path, '<p>Full page</p>'));
});

async function exercise(browser, origin) {
  const page = await browser.newPage({ baseURL: origin, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.addInitScript(() => {
    window.events = [];
    for (const name of ['before-swap', 'after-swap']) {
      document.addEventListener('redweft:' + name, () => events.push(name));
    }
    const original = window.fetch;
    window.received = 0;
    window.fetch = async (url, options) => {
      const path = new URL(url).pathname;
      if (path === '/late') {
        // Even a non-cooperative fetch completing after cancellation is stale.
        window.lateSignal = options.signal;
        const response = await original(url, { ...options, signal: undefined });
        const data = await response.arrayBuffer();
        return new Response(new ReadableStream({
          start(controller) { controller.enqueue(new Uint8Array(data)); },
          cancel() { window.lateCancelled = true; },
        }), { headers: response.headers });
      }
      const response = await original(url, options);
      if (path !== '/bytes') return response;
      // Force one-byte reads even if Chrome coalesces the TCP writes.
      const body = response.body.pipeThrough(new TransformStream({
        transform(chunk, controller) {
          window.received += chunk.length;
          for (let i = 0; i < chunk.length; i++) controller.enqueue(chunk.subarray(i, i + 1));
        },
      }));
      return new Response(body, { headers: response.headers });
    };
  });
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor();
  const click = path => page.evaluate(path => {
    const link = document.createElement('a');
    link.href = path;
    link.textContent = 'Visit';
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
  async function open(path, status, kind) {
    const next = hold(new URL(path, origin).pathname, status, kind);
    await click(path);
    const result = await next();
    assert.equal(result.request.headers['redweft-stream'], '1');
    return result;
  }
  const notes = page.getByLabel('Notes');
  await page.goto('/');
  const initial = await page.evaluate(() => history.length);
  const bytes = await open('/bytes');
  await notes.fill('Before shell');
  await notes.evaluate(el => { window.shared = el; });
  const wire = Buffer.from(shell('Tides 🌊'));
  const split = wire.indexOf('🌊') + 2;
  bytes.reply.write(wire.subarray(0, split));
  await page.waitForFunction(size => window.received === size, split);
  await heading('/');
  assert.deepEqual(await page.evaluate(() => events), []);
  bytes.reply.write(wire.subarray(split));
  await heading('Tides 🌊');
  assert.equal(await page.getByRole('status').count(), 3);
  assert.ok(await page.locator('footer').isVisible());
  assert.ok(await notes.evaluate(el => el === shared && document.activeElement === el));
  assert.equal(await page.evaluate(() => history.length), initial + 1);
  await page.evaluate(() => { location.hash = 'end'; });
  await page.waitForURL('**/bytes#end');
  await page.goBack();
  await page.waitForURL('**/bytes');
  bytes.reply.write(ready(2, '海 🌊\nÉtude <input aria-label="Proof"><script>window.executed=true</script>'));
  const proof = page.getByLabel('Proof');
  await proof.fill('Local edit');
  await proof.evaluate(el => { window.proof = el; });
  bytes.reply.write(error(1));
  await page.getByRole('alert').waitFor();
  assert.equal(await page.getByRole('status').count(), 1);
  bytes.reply.end(ready(0, 'Ebb'));
  await page.getByText('Ebb', { exact: true }).waitFor();
  assert.deepEqual(await page.locator('[data-redweft-stream] > div').allTextContents(),
    ['Ebb', 'Stock unavailable', '海 🌊\nÉtude window.executed=true']);
  assert.equal(await page.evaluate(() => window.executed), undefined);
  assert.equal(await notes.inputValue(), 'Before shell');
  assert.ok(await proof.evaluate(el => el === window.proof && document.activeElement === el && el.value === 'Local edit'));
  assert.deepEqual(await page.evaluate(() => events), ['before-swap', 'after-swap']);

  // Reject bad records without discarding the shell, prior results or notes.
  for (const [path, tail] of [
    ['/eof', ''], ['/truncated', ready(1, 'Cut').slice(0, -1)],
    ['/invalid', '{not JSON}\n'], ['/utf8', Buffer.from([0xe2, 0x82])],
    ['/duplicate', ready(2, 'Overwrite')], ['/unknown', ready(9, 'Missing')],
    ['/base', ready(0, '<base href="/other/">')], ['/refresh', ready(1, '<meta http-equiv="refresh" content="0">')],
    ['/disconnect', null],
  ]) {
    const { reply } = await open(path);
    reply.write(shell(path) + ready(2, 'Keep me'));
    await heading(path);
    await page.getByText('Keep me').waitFor();
    if (tail === null) reply.destroy();
    else reply.end(tail);
    await page.waitForFunction(() => document.querySelectorAll('[role=alert]').length === 2);
    assert.deepEqual(await page.getByRole('alert').allTextContents(), ['Content unavailable', 'Content unavailable']);
    assert.equal(await page.getByRole('status').count(), 0);
    assert.ok(await page.getByText('Keep me').isVisible());
    assert.ok(await notes.evaluate(el => el === shared && el.value === 'Before shell'));
    assert.equal(await page.title(), path);
    assert.equal(await page.evaluate(() => document.baseURI), origin + path);
  }

  // Test an actual transport abort after the shell and while reading a region.
  const leaving = await open('/leaving');
  leaving.reply.write(shell('Leaving') + ready(1, 'Old').slice(0, -5));
  await heading('Leaving');
  await click('/elsewhere');
  await heading('/elsewhere');
  assert.equal(await bounded(leaving.closed, 'Old response remained open'), false);

  const late = await open('/late');
  const current = await open('/current');
  current.reply.write(shell('Current', 1));
  await heading('Current');
  assert.ok(await page.evaluate(() => lateSignal.aborted));
  late.reply.end(shell('Stale', 1) + ready(0, 'Wrong'));
  await page.waitForFunction(() => window.lateCancelled);
  current.reply.end(ready(0, 'Right'));
  await page.getByText('Right').waitFor();
  assert.equal(await page.title(), 'Current');
  assert.equal(page.url(), origin + '/current');
  assert.equal(await page.getByText('Wrong').count(), 0);

  // Back cancels the first response. Forward can return to the same shell
  // before Back's fetch resolves, so the interrupted regions must restart.
  await page.goto('/');
  await notes.fill('History');
  const outgoing = await open('/one');
  outgoing.reply.write(shell('One', 1));
  await heading('One');
  const back = hold('/', 200, 'text/html');
  await page.goBack();
  const home = await back();
  assert.equal(await bounded(outgoing.closed, 'Back did not cancel'), false);
  const forward = hold('/one');
  await page.goForward();
  const again = await forward();
  assert.equal(await bounded(home.closed, 'Forward did not cancel'), false);
  again.reply.end(shell('One again', 1) + ready(0, 'New'));
  await heading('One again');
  await page.getByText('New').waitFor();
  assert.equal(await notes.inputValue(), 'History');
  assert.equal(await page.evaluate(() => document.body.inert), false);

  // The shell alone cannot focus a later fragment or restore a long page.
  await page.goto('/');
  const chapter = ready(0, '<div style="height:120vh">Preface</div><h2 id="chapter">Chapter</h2><div style="height:120vh"></div>');
  const anchor = await open('/book#chapter');
  anchor.reply.write(shell('Book', 1));
  await heading('Book');
  anchor.reply.end(chapter);
  await heading('Chapter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'chapter');
  assert.ok(await page.evaluate(() => scrollY > 0));
  await page.evaluate(() => scrollTo(0, 520));
  await page.goBack();
  await heading('/');
  const repeat = hold('/book');
  await page.goForward();
  const book = await repeat();
  book.reply.write(shell('Book', 1));
  await heading('Book');
  book.reply.end(chapter);
  await heading('Chapter');
  assert.equal(await page.evaluate(() => scrollY), 520);
  const editing = await open('/draft#chapter');
  editing.reply.write(shell('Draft', 1));
  await heading('Draft');
  await notes.fill('Still writing');
  editing.reply.end(chapter);
  await heading('Chapter');
  assert.ok(await notes.evaluate(el => document.activeElement === el && el.value === 'Still writing'));

  // Hover cannot publish or cache a stream. Activation can claim the same
  // response while its headers are in flight.
  const hover = hold('/intent');
  await page.evaluate(() => {
    const link = document.createElement('a');
    link.href = '/intent';
    document.body.append(link);
    link.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
  });
  const prefetched = await hover();
  prefetched.reply.write(shell('Speculative'));
  assert.equal(await bounded(prefetched.closed, 'Unclaimed stream remained open'), false);
  assert.equal(await page.title(), 'Draft');
  const fresh = await open('/intent');
  fresh.reply.end(shell('Fresh', 1) + ready(0, 'New data'));
  await heading('Fresh');
  const claim = hold('/claim');
  await page.evaluate(() => {
    const link = document.createElement('a');
    link.href = '/claim';
    document.body.append(link);
    link.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
    link.click();
  });
  const claimed = await claim();
  claimed.reply.write(shell('Claimed', 1));
  await heading('Claimed');
  claimed.reply.end(ready(0, 'One request'));
  await page.getByText('One request').waitFor();

  // The before-swap hook can edit or replace the incoming outlet.
  await page.evaluate(() => {
    document.addEventListener('redweft:before-swap', event => {
      const main = event.newDocument.querySelector('main');
      main.replaceWith(main.cloneNode(true));
    }, { once: true });
  });
  const cloned = await open('/clone');
  cloned.reply.end(shell('Cloned', 1) + ready(0, 'On the clone'));
  await page.getByText('On the clone').waitFor();
  const retained = await open('/retained');
  retained.reply.write(shell('Default', 1).replace('<main ', '<main data-redweft-default '));
  await page.waitForFunction(() => document.title === 'Default');
  assert.ok(await page.getByText('On the clone').isVisible());
  assert.equal(await bounded(retained.closed, 'Unused regions remained open'), false);

  // A native download or 204 leaves the original page on screen.
  for (const path of ['/empty', '/download']) {
    const live = await open('/still-here' + path);
    live.reply.write(shell('Still here', 1));
    await heading('Still here');
    const native = path === '/download' ? page.waitForEvent('download') :
      page.waitForResponse(res => res.request().isNavigationRequest() && res.url() === origin + path);
    await click(path);
    await native;
    live.reply.end(ready(0, 'Still receiving'));
    await page.getByText('Still receiving').waitFor();
    assert.equal(page.url(), origin + '/still-here' + path);

    // A cookie change between the shell and the first record must cancel
    // that stream even if the document retry leaves the old page in view.
    const privatePage = await open('/refresh' + path);
    privatePage.reply.write(shell('Private page', 1).replace('<html ', '<html data-redweft-cache '));
    await heading('Private page');
    const pending = await open(path);
    const retry = path === '/download' ? page.waitForEvent('download') :
      page.waitForResponse(res => res.request().isNavigationRequest() && res.url() === origin + path);
    await page.evaluate(value => { document.cookie = 'edition=' + value + '; Path=/'; }, path.slice(1));
    await retry;
    assert.equal(await bounded(privatePage.closed, 'Old stream still connected'), false);
    assert.equal(await bounded(pending.closed, 'Old visit still connected'), false);
    await page.getByRole('alert').filter({ hasText: 'Content unavailable' }).waitFor();
    assert.equal(page.url(), origin + '/refresh' + path);

    // The cookie can change first. Cancelling its replacement request
    // must not leave the old, disconnected placeholders pending forever.
    const privatePath = '/cookie-first' + path;
    const previous = await open(privatePath);
    previous.reply.write(shell('Earlier session', 1).replace('<html ', '<html data-redweft-cache '));
    await heading('Earlier session');
    const replacement = hold(privatePath);
    await page.evaluate(value => { document.cookie = 'edition=next-' + value + '; Path=/'; }, path.slice(1));
    const reading = await replacement();
    const stayed = path === '/download' ? page.waitForEvent('download') :
      page.waitForResponse(res => res.request().isNavigationRequest() && res.url() === origin + path);
    await click(path);
    await stayed;
    assert.equal(await bounded(previous.closed, 'Old stream still connected'), false);
    assert.equal(await bounded(reading.closed, 'Replacement still connected'), false);
    await page.getByRole('alert').filter({ hasText: 'Content unavailable' }).waitFor();
    assert.equal(page.url(), origin + privatePath);
  }

  // The intercepted page needs a full template, but the background is
  // still live. Escape and Forward must preserve the edited region.
  const gallery = await open('/gallery');
  // Escape restores keyboard focus. Keep that focus from consuming the
  // response reserved for the subsequent Forward visit.
  const launcher = '<a href="/detail" data-redweft-intercept="detail" data-redweft-no-prefetch>Preview</a>';
  gallery.reply.write(shell('Gallery', 2, launcher) + ready(0, '<input aria-label="Title">'));
  await heading('Gallery');
  const title = page.getByLabel('Title');
  await title.fill('Local edit');
  await title.evaluate(el => { window.edited = el; });
  const preview = hold('/detail', 200, 'text/html');
  await page.getByText('Preview').evaluate(link => { window.launcher = link; link.click(); });
  const detail = await preview();
  assert.equal(detail.request.headers['redweft-stream'], undefined);
  const detailHtml = documentHtml('Detail', '<template data-redweft-modal="detail"><button>Close</button></template>');
  detail.reply.end(detailHtml);
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForURL('**/gallery');
  await page.waitForFunction(() => document.activeElement === launcher);
  assert.ok(await title.evaluate(el => el === edited && el.value === 'Local edit'));
  const reopen = hold('/detail', 200, 'text/html');
  await page.goForward();
  (await reopen()).reply.end(detailHtml);
  await page.getByRole('dialog').waitFor();
  gallery.reply.end(ready(1, 'Restored'));
  await page.getByText('Restored').waitFor();
  assert.ok(await page.evaluate(() => !!document.activeElement.closest('dialog')));
  await page.goBack();
  await page.waitForFunction(() => document.activeElement === launcher);
  assert.ok(await title.evaluate(el => el === edited && el.value === 'Local edit'));
  assert.ok(await page.getByRole('dialog').isHidden());
  assert.equal(await notes.inputValue(), 'Still writing');

  // A default outlet normally keeps a selection. A cancelled selection
  // cannot complete, so use the default until Back fetches it again.
  const selection = await open('/selection');
  selection.reply.write(shell('Selected', 1));
  await heading('Selected');
  const list = documentHtml('Choose a print').replace('<main ', '<main data-redweft-default ');
  const fallbackPage = await open('/list', 200, 'text/html');
  fallbackPage.reply.end(list);
  await page.waitForFunction(() => document.title === 'Choose a print');
  assert.equal(await bounded(selection.closed, 'Selection remained open'), false);
  assert.equal(await page.getByRole('status').count(), 0);
  await heading('Choose a print');
  const choose = hold('/selection');
  await page.goBack();
  (await choose()).reply.end(shell('Selected', 1) + ready(0, 'Complete'));
  await page.getByText('Complete').waitFor();
  assert.equal(await notes.inputValue(), 'Still writing');
  const keep = await open('/list', 200, 'text/html');
  keep.reply.end(list);
  await page.waitForFunction(() => document.title === 'Choose a print');
  assert.ok(await page.getByText('Complete').isVisible());
  // Revisiting that same source does not make its unfinished shell suitable
  // for a history entry that previously held a completed selection.
  const picking = await open('/selection');
  picking.reply.write(shell('Picking', 1));
  await heading('Picking');
  const previous = hold('/list', 200, 'text/html');
  const saved = hold('/selection', 200, 'text/html');
  await page.goBack();
  (await previous()).reply.end(list);
  const recovered = await saved();
  assert.equal(recovered.request.headers['redweft-stream'], undefined);
  recovered.reply.end(documentHtml('Reopened'));
  await heading('Reopened');
  assert.equal(await bounded(picking.closed, 'Back kept incomplete selection'), false);
  assert.equal(await page.title(), 'Choose a print');
  assert.equal(await notes.inputValue(), 'Still writing');

  // A canonical URL update does not remove the mounted shell.
  const canonical = await open('/alias');
  canonical.reply.write(shell('New name', 1));
  await heading('New name');
  await page.evaluate(() => history.replaceState(null, '', '/canonical'));
  canonical.reply.end(ready(0, 'Same document'));
  await page.getByText('Same document').waitFor();
  assert.equal(await page.getByRole('status').count(), 0);
  assert.equal(page.url(), origin + '/canonical');

  // A separate, buffered outlet can have its own numbered loading slots.
  // Back restores its completed HTML beside the destination's live stream.
  const withDetail = (html, detail) => html.replace(/<dialog .*?<\/dialog>/, detail);
  const selected = withDetail(documentHtml('Selected'), '<aside data-redweft-outlet="detail">' +
    '<div data-redweft-stream><div data-redweft-slot="0">Loading</div><div data-redweft-slot="1">Waiting</div>' +
    '<div data-redweft-ready>Last selection</div><redweft-swap hidden data-slot="1"></redweft-swap>' +
    '<div data-redweft-ready>Price</div><redweft-swap hidden data-slot="0"></redweft-swap>' +
    '<span hidden data-redweft-end></span></div></aside>');
  const browse = line(withDetail(JSON.parse(shell('Browse', 1)),
    '<aside data-redweft-outlet="detail" data-redweft-default>Choose one</aside>'));
  (await open('/print', 200, 'text/html')).reply.end(selected);
  await page.getByText('Last selection').waitFor();
  (await open('/browse')).reply.end(browse + ready(0, 'List one'));
  await page.getByText('List one').waitFor();
  assert.ok(await page.getByText('Last selection').isVisible());
  (await open('/other', 200, 'text/html')).reply.end(documentHtml('Other'));
  await heading('Other');
  assert.equal(await page.getByText('Last selection').count(), 0);
  const reload = hold('/browse');
  const selectedAgain = hold('/print', 200, 'text/html');
  await page.goBack();
  (await reload()).reply.end(browse + ready(0, 'List two'));
  const restored = await selectedAgain();
  assert.equal(restored.request.headers['redweft-stream'], undefined);
  restored.reply.end(selected);
  await page.getByText('List two').waitFor();
  assert.ok(await page.getByText('Last selection').isVisible());
  assert.equal(await notes.inputValue(), 'Still writing');

  // The first shell has already committed. Its private region must be
  // cancelled when the visible session changes, even without another link.
  const old = await open('/private');
  old.reply.write(shell('Private', 1).replace('<html ', '<html data-redweft-cache '));
  await heading('Private');
  const refreshed = hold('/private');
  await page.evaluate(() => { document.cookie = 'edition=new; Path=/'; });
  assert.equal(await bounded(old.closed, 'Old delivery still connected'), false);
  const updated = await refreshed();
  assert.match(updated.request.headers.cookie, /edition=new/);
  updated.reply.end(shell('Private', 1) + ready(0, 'Current caption'));
  await page.getByText('Current caption').waitFor();

  // An invalid or incompatible first record uses the normal document path.
  for (const [path, status, first] of [
    ['/missing', 404, shell('Not a page')], ['/error', 500, shell('Not a page')],
    ['/bad-shell', 200, shell('Bad').replace('press', 'wrong')],
    ['/no-slots', 200, line(documentHtml('Missing slots'))],
    ['/malformed', 200, '"incomplete'],
  ]) {
    const { reply } = await open(path, status);
    reply.end(first);
    await page.getByText('Full page').waitFor();
    await heading(path);
    assert.equal(await page.evaluate(() => window.events.length), 0);
  }
  // A browser without the stream decoder still uses the HTML path.
  await page.evaluate(() => { window.TextDecoderStream = undefined; });
  const buffered = hold('/buffered', 200, 'text/html');
  await click('/buffered');
  const fallback = await buffered();
  assert.equal(fallback.request.headers['redweft-stream'], undefined);
  fallback.reply.end(documentHtml('Buffered'));
  await heading('Buffered');
  assert.deepEqual(await page.evaluate(() => events), ['before-swap', 'after-swap']);
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
    try { await exercise(browser, 'http://127.0.0.1:' + server.address().port); }
    finally { await browser.close(); }
  } finally {
    server.close();
    server.closeAllConnections();
  }
})();
