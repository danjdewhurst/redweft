import node from '@astrojs/node';
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'server', adapter: node({ mode: 'standalone' }), trailingSlash: 'always',
  cacheDir: './.cache/astro', vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
});
