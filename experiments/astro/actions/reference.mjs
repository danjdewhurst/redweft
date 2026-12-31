// Keep the adapter's static files and action dispatch together. Each journey
// starts a fresh production handler with empty caches and its own two rows.
import { createServer } from 'node:http';
import { once } from 'node:events';

process.env.ASTRO_NODE_AUTOSTART = 'disabled';
const { handler } = await import('./dist/server/entry.mjs');
const server = createServer(handler);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
process.once('SIGTERM', () => {
  server.close();
  server.closeAllConnections();
});
console.log('http://127.0.0.1:' + server.address().port);
