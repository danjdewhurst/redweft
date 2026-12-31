import { defineConfig } from 'astro/config';

export default defineConfig({
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
  trailingSlash: 'always',
});
