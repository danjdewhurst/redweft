import { once } from 'node:events';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';

// Use real HTTP redirects. Both loopback origins serve only this build.
export async function serve(dir, check) {
  const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.webm': 'video/webm' };
  const files = new Map();
  for (const name of readdirSync(dir, { recursive: true })) {
    const type = types[extname(name)];
    if (type) files.set('/' + name.replace(/index\.html$/, ''), { type, body: readFileSync(join(dir, name)) });
  }
  function send(req, res) {
    const { pathname } = new URL(req.url, 'http://127.0.0.1');
    if (pathname === '/old/') return res.writeHead(302, { Location: '/middle/' }).end();
    if (pathname === '/away/') return res.writeHead(302, { Location: other + '/middle/' }).end();
    const file = files.get(pathname);
    if (!file) return res.writeHead(404).end();
    // Make a redirected response readable so the router must check its origin.
    if (req.socket.localPort === second.address().port) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Content-Type', file.type);
    res.setHeader('Cache-Control', 'no-store');
    // Chrome requests the remainder of the film when seeking.
    const start = req.headers.range?.match(/^bytes=(\d+)-$/)?.[1];
    if (file.type === 'video/webm' && start !== undefined) {
      const size = file.body.length;
      if (Number(start) >= size) return res.writeHead(416).end();
      res.writeHead(206, {
        'Accept-Ranges': 'bytes', 'Content-Range': 'bytes ' + start + '-' + (size - 1) + '/' + size,
        'Content-Length': size - Number(start),
      });
      return res.end(file.body.subarray(Number(start)));
    }
    res.end(file.body);
  }
  async function listen(server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
  }
  await using first = createServer(send);
  await using second = createServer(send);
  const origin = await listen(first);
  const other = await listen(second);
  await check({ origin, other });
}
