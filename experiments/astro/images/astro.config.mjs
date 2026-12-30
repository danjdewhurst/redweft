import { defineConfig } from 'astro/config';

export default defineConfig({
  cacheDir: '.cache/astro',
  image: { layout: 'constrained', breakpoints: [320, 640] },
});
