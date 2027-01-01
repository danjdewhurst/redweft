import { existsSync } from 'node:fs';
import { defineConfig, memoryCache } from 'astro/config';
import node from '@astrojs/node';

const provider = existsSync('guard') ? {
  name: 'guarded-memory', entrypoint: new URL('./src/guarded-memory.mjs', import.meta.url), config: { max: 8 },
} : memoryCache({ max: 8 });

export default defineConfig({
  output: 'server',
  adapter: existsSync('no-adapter') ? undefined : node({ mode: 'middleware' }),
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
  cache: existsSync('no-provider') ? undefined : { provider },
  routeRules: { '/walks/': { maxAge: 2, swr: 1, tags: ['walks'] } },
  session: { driver: { entrypoint: new URL('./src/refuse.mjs', import.meta.url) } },
});
