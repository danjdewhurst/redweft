import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, relative } from 'node:path';
import { createInterface } from 'node:readline';

// The Astro comparison uses the same file-only host without installing Next.
const nextBinary = () => createRequire(import.meta.url).resolve('next/dist/bin/next');

export function run(command, args, cwd, env = process.env) {
  execFileSync(command, args, { cwd, env, timeout: 180_000, stdio: ['ignore', 2, 2] });
}

export function build(project, mode) {
  run(process.execPath, [nextBinary(), 'build'], project, {
    ...process.env, STUDIES_EXPORT: mode === 'export' ? '1' : '0',
  });
}

export function nextServer(project, mode, database, inspect) {
  const args = [nextBinary(), mode === 'dev' ? 'dev' : 'start', '--hostname', '127.0.0.1', '--port', '0'];
  return serve(process.execPath, args, project, inspect, {
    STUDIES_DATABASE: database, STUDIES_ROLE: 'editor', STUDIES_EXPORT: '0',
  });
}

// Both CLIs print the actual loopback port selected by the kernel.
export async function serve(command, args, cwd, inspect, env = {}) {
  const server = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 2] });
  const exit = once(server, 'exit');
  try {
    const ready = new Promise((resolve, reject) => {
      let origin;
      const lines = createInterface({ input: server.stdout });
      lines.on('line', line => {
        origin ??= line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (origin && (command !== process.execPath || line.includes('Ready in'))) resolve(origin);
      });
      AbortSignal.timeout(60_000).onabort = () => reject(Error('Listener did not become ready'));
    });
    const origin = await Promise.race([ready, exit.then(([code]) => {
      throw Error(`Listener exited during startup (${code})`);
    })]);
    return await inspect(origin, server);
  } finally {
    if (server.pid && server.exitCode === null && server.signalCode === null) {
      server.kill();
      const timer = setTimeout(() => server.kill('SIGKILL'), 5000);
      try { await exit; } finally { clearTimeout(timer); }
    }
  }
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

// One host policy for both exports. Serve only the files we actually emitted.
// In particular, never fall back to a different page on a missing path.
// A host may know the type of extensionless files such as opengraph-image.
export async function staticServer(root, inspect, mediaType = () => undefined) {
  const files = new Map();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    files.set('/' + relative(root, file), file);
  }
  const server = createServer((request, reply) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    const file = files.get(path.endsWith('/') ? path + 'index.html' : path);
    if (!file) return reply.writeHead(404).end();
    reply.setHeader('Content-Type', mediaType(path) ?? types[extname(file)] ?? 'application/octet-stream');
    reply.end(readFileSync(file));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await inspect(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
