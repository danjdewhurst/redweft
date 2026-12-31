import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { handler } from './dist/server/entry.mjs';

// Keep the deterministic wall clock inside this disposable adapter process.
Date.now = () => Number(readFileSync('clock', 'utf8'));
const published = new Map([
  ['/menu.json', 'application/json'],
  ['/bakery.css', 'text/css'],
]);
const server = createServer((req, res) => {
  const type = published.get(req.url);
  if (type) {
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=60' });
    return res.end(readFileSync('dist/client' + req.url));
  }
  return handler(req, res, () => { res.writeHead(404); res.end(); });
});
server.listen(0, '127.0.0.1', () => process.send('http://127.0.0.1:' + server.address().port));
