import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

export function files(root) {
  const found = [];
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (item.isDirectory()) continue;
    assert.ok(item.isFile(), 'asset_path  Expected a regular file under ' + root);
    found.push(relative(root, join(item.parentPath, item.name)));
  }
  return found.sort();
}

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export const clientEntries = [
  'app/stations/[slug]/editor.tsx',
  'app/stations/[slug]/error.tsx',
  'app/stations/notebook.tsx',
];

const clientSources = new Set([...clientEntries, 'app/client.ts', 'app/log.css', 'app/shared.ts']);
const serverOnly = [
  'STATION_DATABASE', 'STATION_ROLE', 'node:sqlite', 'UPDATE stations SET',
  'The station gauge is offline.', '?saved=1',
];
const shared = 'Station record';
const client = 'station-panel';

function rejectServerCode(text, file, code) {
  if (serverOnly.some(marker => text.includes(marker))) {
    throw Error(code + '  Server implementation in ' + file);
  }
}

// Turbopack emits indexed maps as well as single maps. Inspect decoded content
// and original source paths, even for files not referenced by a page manifest.
function inspectMap(map, file) {
  if (map.version !== 3) throw Error('client_map  Unsupported source map in ' + file);
  if (map.sections) {
    for (const section of map.sections) inspectMap(section.map, file);
    return;
  }
  for (const name of map.sources) {
    const path = map.sourceRoot ? map.sourceRoot + '/' + name : name;
    const source = decodeURIComponent(path).replaceAll('\\', '/').split(/[?#]/)[0];
    const match = source.match(/(?:^|\/)(app\/.*\.(?:ts|tsx|css))$/);
    if (match && !source.includes('/node_modules/') && !clientSources.has(match[1])) {
      throw Error('client_map  Unexpected source ' + match[1] + ' in ' + file);
    }
  }
  for (const content of map.sourcesContent ?? []) {
    if (content) rejectServerCode(content, file, 'client_map');
  }
}

export function inspectClient(file, text, production = false) {
  if (file.endsWith('.map')) return inspectMap(JSON.parse(text), file);
  rejectServerCode(text, file, 'client_bundle');
  // Ignore string templates in the development runtime that construct a
  // mapping URL at run time. Embedded JSON starts with '{', '%' or base64.
  const inline = /(?:\/\/[#@]|\/\*[#@])\s*sourceMappingURL=data:application\/json([^,\s]*),([\w{%+][^\s*]*)/g;
  for (const [, format, data] of text.matchAll(inline)) {
    if (production) throw Error('client_map  Inline production source map in ' + file);
    const contents = format.endsWith(';base64') ? Buffer.from(data, 'base64').toString() : decodeURIComponent(data);
    inspectMap(JSON.parse(contents), file);
  }
}

export function inspectAssets(dist, production) {
  const root = join(dist, 'static');
  const assets = [];
  let maps = 0;
  let hasClient = false;
  let hasShared = false;
  for (const name of files(root)) {
    const bytes = readFileSync(join(root, name));
    const text = bytes.toString();
    inspectClient(name, text, production);
    if (name.endsWith('.map')) {
      maps++;
      continue;
    }
    assert.match(name, /\.(?:js|css)$/, 'asset_type  Only JavaScript and CSS are supported.');
    if (name.endsWith('.js')) {
      hasClient ||= text.includes(client);
      hasShared ||= text.includes(shared);
    }
    assets.push({ path: '/_next/static/' + name, sha256: digest(bytes) });
  }
  assert.ok(hasClient && hasShared, 'client_bundle  Missing the client or shared implementation.');
  const chunks = join(dist, 'server/chunks');
  const missing = new Set([...serverOnly, shared]);
  for (const name of files(chunks)) {
    if (!name.endsWith('.js')) continue;
    const text = readFileSync(join(chunks, name), 'utf8');
    for (const marker of missing) if (text.includes(marker)) missing.delete(marker);
  }
  assert.equal(missing.size, 0, 'server_bundle  Missing the server or shared implementation.');
  return { assets, maps };
}
