import assert from 'node:assert/strict';

// Look for the HTML, excluding script records carrying a second copy of the text.
export async function measure(parts, start, stop) {
  let html = '', first, last, loadingRead, readyRead, reads = 0;
  for await (const part of parts) {
    reads++;
    html += part;
    const elapsed = performance.now() - start;
    if (!loadingRead && html.includes('<p>Checking platform…</p>')) {
      first = elapsed;
      loadingRead = reads;
      stop?.();
    }
    if (!readyRead && html.includes('<p>Platform 2 confirmed</p>')) {
      last = elapsed;
      readyRead = reads;
    }
  }
  assert.ok(readyRead > loadingRead, 'Loading and confirmed states must arrive in separate reads');
  assert.match(html, /<\/html>\s*$/);
  return [first, last].map(Math.round).join('/');
}
