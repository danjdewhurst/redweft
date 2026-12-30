import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';
import vue from '@vitejs/plugin-vue';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Build into separate, new directories. Node code and the intermediate
// render plan stay private. Only the client bundle is eligible for export.
async function bundle(ssr, names) {
  const outDir = ssr ? '.server' : '.client';
  mkdirSync(outDir);
  const input = Object.fromEntries(names.map(name => [name, resolve('entries', name + '.js')]));
  return build({
    configFile: false, publicDir: false, logLevel: 'warn', cacheDir: '.cache/renderers',
    resolve: { preserveSymlinks: true },
    plugins: [vue(), svelte()],
    build: {
      ssr, outDir, emptyOutDir: false,
      // The Blood site loads these modules by name. There is no HTML
      // entry in this bundle from which Vite could infer the public exports.
      rolldownOptions: {
        input, preserveEntrySignatures: 'strict',
        output: { format: 'es', entryFileNames: '[name].js', chunkFileNames: 'shared-[hash].js' },
      },
    },
  });
}

await bundle(true, ['server']);
const { workshop } = await import('./.server/server.js');
const views = await workshop();
const { output } = await bundle(false, ['react', 'vue', 'svelte']);
const assets = output.map(file => {
  assert.equal(file.type, 'chunk');
  if (file.isEntry) assert.deepEqual(file.exports, ['mount'], file.fileName);
  assert.match(file.fileName, /^(?:react|vue|svelte|shared-[\w-]+)\.js$/);
  return '/' + file.fileName;
}).sort();
writeFileSync('.server/plan.json', JSON.stringify({ views, assets }), { flag: 'wx' });
