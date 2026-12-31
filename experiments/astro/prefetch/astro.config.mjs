import { defineConfig } from 'astro/config';

export default defineConfig({
  prefetch: { prefetchAll: false, defaultStrategy: 'hover' },
  trailingSlash: 'always',
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
});
