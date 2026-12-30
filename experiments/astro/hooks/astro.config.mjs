import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import { hours } from './integration.mjs';

const venue = JSON.parse(readFileSync('venue.json', 'utf8'));
export default defineConfig({
  integrations: venue.enabled ? [hours(venue)] : [],
  output: 'static', trailingSlash: 'always',
  devToolbar: { enabled: false },
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
});
