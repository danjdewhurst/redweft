// Isolate the reference's generated modules in one process per release.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const mixed = process.argv[2] === 'mixed';
const publicBase = process.argv[4] ?? '';
const root = resolve(mixed ? 'client' : '.');
const runtime = mixed ? await import(pathToFileURL(resolve('server/entry.mjs'))) : null;
const published = new Map();
const types = { '.html': 'text/html', '.css': 'text/css' };
for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
  if (!file.isFile() || !Object.hasOwn(types, extname(file.name))) continue;
  const path = join(file.parentPath, file.name);
  published.set(publicBase + '/' + relative(root, path).replace(/index\.html$/, ''),
    { bytes: readFileSync(path), type: types[extname(file.name)] });
}
const server = createServer((req, res) => {
  const path = req.url.split('?')[0];
  const resource = published.get(path);
  const missing = () => { res.writeHead(404); res.end(); };
  if (!resource) return runtime ? runtime.handler(req, res, missing) : missing();
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }
  res.writeHead(200, { 'Content-Type': resource.type, 'Cache-Control': 'public, max-age=60' });
  res.end(resource.bytes);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
process.once('SIGTERM', () => {
  server.close();
  server.closeAllConnections();
});
console.log('http://127.0.0.1:' + server.address().port);
