import { defineConfig } from 'astro/config';

export default defineConfig({
  base: '/atlas/',
  build: { inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
});
