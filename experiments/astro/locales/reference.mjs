// Start the actual standalone adapter on a private ephemeral port.
import { once } from 'node:events';

process.env.ASTRO_NODE_AUTOSTART = 'disabled';
process.env.ASTRO_NODE_LOGGING = 'disabled';
process.env.HOST = '127.0.0.1';
process.env.PORT = '0';
const { startServer } = await import('./dist/server/entry.mjs');
const { server } = startServer();
await once(server.server, 'listening');
process.once('SIGTERM', () => server.stop());
console.log('http://127.0.0.1:' + server.server.address().port);
