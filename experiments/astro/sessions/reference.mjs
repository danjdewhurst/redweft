import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { handler } from './dist/server/entry.mjs';
import { privateByDefault } from './private-by-default.mjs';

// Keep the deterministic wall clock inside this disposable adapter process.
Date.now = () => Number(readFileSync('clock', 'utf8'));
const published = new Map([
  ['/menu.json', 'application/json'],
  ['/bakery.css', 'text/css'],
]);
const answer = (req, res) => {
  const type = published.get(req.url);
  if (type) {
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=60' });
    return res.end(readFileSync('dist/client' + req.url));
  }
  return handler(req, res, () => { res.writeHead(404); res.end(); });
};
const server = createServer(process.argv.includes('private') ? privateByDefault(answer) : answer);
server.listen(0, '127.0.0.1', () => process.send('http://127.0.0.1:' + server.address().port));
