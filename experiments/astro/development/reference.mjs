import { dev } from 'astro';

const server = await dev({ logLevel: 'warn' });
console.log('http://127.0.0.1:' + server.address.port + '/');
process.stdin.resume();
process.stdin.on('end', async () => {
  await server.stop();
  process.exit(0);
});
