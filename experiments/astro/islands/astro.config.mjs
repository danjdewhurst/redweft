import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';

export default defineConfig({
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
  integrations: [vue()],
  trailingSlash: 'always',
});
