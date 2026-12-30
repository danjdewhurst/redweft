import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import { mixed } from './edition.mjs';

export default defineConfig({
  output: mixed ? 'server' : 'static',
  adapter: mixed ? node({ mode: 'middleware' }) : undefined,
  security: { allowedDomains: [{ protocol: 'http', hostname: '127.0.0.1' }] },
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
});
