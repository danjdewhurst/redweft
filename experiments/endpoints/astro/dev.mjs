import { dev } from 'astro';

const server = await dev({
  server: { host: '127.0.0.1', port: 0 }, devToolbar: { enabled: false }, logLevel: 'silent',
});
console.log('http://127.0.0.1:' + server.address.port);
process.once('SIGTERM', () => server.stop());
