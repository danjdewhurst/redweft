import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

export default defineConfig({
  adapter: node({ mode: 'middleware' }),
  server: { host: '127.0.0.1', port: 0 },
  devToolbar: { enabled: false },
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
});
