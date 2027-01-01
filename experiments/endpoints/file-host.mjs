// Serve an explicit list of public files. Usage: node file-host.mjs DIR RULES [ENTRY]
// RULES is a JSON map from URL to response headers. It is not a build output, so a
// build cannot add a file or a header. ENTRY is a built handler for every other URL.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, rules, entry] = process.argv.slice(2);
// Read each file once. A missing file stops the host here. No request reaches the disk.
const files = new Map(Object.entries(JSON.parse(readFileSync(rules, 'utf8')))
  .map(([url, headers]) => [url, { headers, bytes: readFileSync(join(dir, url)) }]));
const app = entry && (await import(pathToFileURL(resolve(entry)))).handler;

const server = createServer((req, res) => {
  const reply = (status, headers, body) => {
    res.writeHead(status, { ...headers, 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
  };
  const missing = () => reply(404, { 'Content-Type': 'text/plain' }, 'Not Found\n');
  const file = files.get(req.url.split('?')[0]);
  if (!file) return app ? app(req, res, missing) : missing();
  if (req.method === 'GET' || req.method === 'HEAD') return reply(200, file.headers, file.bytes);
  reply(405, { 'Content-Type': 'text/plain', Allow: 'GET, HEAD' }, 'Method Not Allowed\n');
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port));
process.once('SIGTERM', () => {
  server.close();
  server.closeAllConnections();
});
