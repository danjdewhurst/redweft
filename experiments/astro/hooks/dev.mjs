import { dev } from 'astro';

const server = await dev({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
process.once('SIGTERM', async () => { await server.stop(); });
console.log('http://127.0.0.1:' + server.address.port);
