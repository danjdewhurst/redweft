import assert from 'node:assert/strict';

// Look for the HTML, excluding script records carrying a second copy of the text.
export async function measure(parts, start, stop) {
  let html = '', first, last, loadingRead, readyRead, reads = 0;
  let draining = false, failure;
  for await (const part of parts) {
    reads++;
    html += part;
    const elapsed = performance.now() - start;
    if (!loadingRead && html.includes('<p>Checking platform…</p>')) {
      first = elapsed;
      loadingRead = reads;
      // Keep reading while the shutdown probe runs. Awaiting it here would
      // conceal a result that was already waiting in the next buffer.
      if (stop) stop().then(() => { draining = true; }, error => { failure = error; });
    }
    if (!readyRead && html.includes('<p>Platform 2 confirmed</p>')) {
      last = elapsed;
      readyRead = reads;
      if (stop) {
        assert.ifError(failure);
        assert.ok(draining, 'Expected a 503 during drain before platform confirmation');
      }
    }
  }
  assert.ok(readyRead > loadingRead, 'Loading and confirmed states must arrive in separate reads');
  assert.match(html, /<\/html>\s*$/);
  return [first, last].map(Math.round).join('/');
}
