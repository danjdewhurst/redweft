import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

// Serve the prerendered shell and assets directly. Give only the separate
// island requests to the real Node adapter from this temporary build.
export async function reference(work, check) {
  const { handler } = await import(pathToFileURL(join(work, 'dist/server/entry.mjs')));
  const root = join(work, 'dist/client');
  const published = new Map();
  const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
  for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !Object.hasOwn(types, extname(file.name))) continue;
    const path = join(file.parentPath, file.name);
    const url = '/' + relative(root, path).replace(/index\.html$/, '');
    published.set(url, { html: readFileSync(path), type: types[extname(path)] });
  }
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const missing = () => { res.writeHead(404); res.end(); };
    if (url.pathname.startsWith('/_server-islands/')) return handler(req, res, missing);
    const resource = published.get(url.pathname);
    if (!resource) return missing();
    res.writeHead(200, { 'Content-Type': resource.type, 'Cache-Control': 'public, max-age=60' });
    res.end(resource.html);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await check('http://127.0.0.1:' + server.address().port);
  } finally {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
}
