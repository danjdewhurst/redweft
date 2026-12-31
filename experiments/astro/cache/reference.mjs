import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { handler } from './dist/server/entry.mjs';

// Keep the adapter and Astro's real memory provider on one synthetic clock.
Date.now = () => 1_800_000_000_000 + (globalThis.walkTime ?? 0);
const css = readFileSync('dist/client/walks.css');
const server = createServer((req, res) => {
  if (req.url === '/walks.css') {
    res.writeHead(200, { 'Content-Type': 'text/css', 'Cache-Control': 'no-store' });
    return res.end(css);
  }
  return handler(req, res, () => { res.writeHead(404); res.end(); });
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port));
process.once('SIGTERM', () => {
  server.close();
  server.closeAllConnections();
});
