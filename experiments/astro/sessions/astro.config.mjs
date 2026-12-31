import { existsSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

export default defineConfig({
  output: 'static', adapter: node({ mode: 'middleware' }),
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
  session: existsSync('disable-sessions') ? false : {
    driver: { entrypoint: new URL('./src/driver.mjs', import.meta.url) },
    ttl: 60,
  },
});
