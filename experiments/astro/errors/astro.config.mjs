import node from '@astrojs/node';
import { defineConfig, memoryCache } from 'astro/config';

export default defineConfig({
  output: 'server', adapter: node({ mode: 'standalone' }), trailingSlash: 'always',
  cache: { provider: memoryCache({ max: 16 }) },
  cacheDir: './.cache/astro', vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
});
