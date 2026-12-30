import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  // node_modules is shared by runs. Keep each project's edits isolated.
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite' },
  site: 'https://journal.invalid',
  trailingSlash: 'always',
  integrations: [sitemap()],
});
