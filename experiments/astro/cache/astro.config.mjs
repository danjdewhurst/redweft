import { existsSync } from 'node:fs';
import { defineConfig, memoryCache } from 'astro/config';
import node from '@astrojs/node';

export default defineConfig({
  output: 'server',
  adapter: existsSync('no-adapter') ? undefined : node({ mode: 'middleware' }),
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
  cache: existsSync('no-provider') ? undefined : { provider: memoryCache({ max: 8 }) },
  routeRules: { '/walks/': { maxAge: 2, swr: 1, tags: ['walks'] } },
  session: { driver: { entrypoint: new URL('./src/refuse.mjs', import.meta.url) } },
});
