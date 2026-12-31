// Run offline in a disposable checkout. No live account or external service.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { build, nextServer, serve, staticServer } from '../servers.mjs';
import { artifacts, checkExport, exercise } from './checks.mjs';
import published from './published.json' with { type: 'json' };

const [name, binary] = process.argv.slice(2);
const native = name === 'redweft' || name === 'redweft-dev';
if (native ? process.argv.length !== 4 || !binary :
    process.argv.length !== 3 || !['dev', 'default', 'components', 'export'].includes(name)) {
  console.error('Use node draft/compare.mjs dev|default|components|export | redweft|redweft-dev PATH_TO_SERVER');
  process.exit(2);
}

const require = createRequire(import.meta.url);
const { engines, dependencies, devDependencies } = require('../package.json');
const tools = { node: process.versions.node, playwright: require('playwright/package.json').version };
assert.equal(tools.node, engines.node);
assert.equal(tools.playwright, devDependencies.playwright);
const mode = name.endsWith('dev') ? 'dev' : name === 'export' ? 'export' : 'production';
const report = { version: 1, name, tools, mode };
const source = import.meta.dirname;
const project = mkdtempSync(join(source, '../.run-draft-'));
const file = path => join(project, path);
const copy = (from, to = from) => cpSync(join(source, from), file(to), { recursive: true });
const settings = {
  cacheComponents: name === 'components', ...(name === 'components' && { partialPrefetching: true }),
  ...(mode === 'export' && { output: 'export' }), devIndicators: false, trailingSlash: true, experimental: { cpus: 2 },
};
process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';

function reference() {
  tools.npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(tools.npm, engines.npm);
  for (const [pkg, pin] of Object.entries(dependencies)) {
    tools[pkg] = require(pkg + '/package.json').version;
    assert.equal(tools[pkg], pin, pkg);
  }
  report.reference = { router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack', settings };
  copy('app');
  copy('../catalogue/app/studies.css', 'app/studies.css');
  if (mode !== 'export') {
    copy('preview', 'app/preview');
    copy('proxy.js');
  }
  writeFileSync(file('next.config.mjs'), 'export default ' + JSON.stringify(settings));

  // These three public artifacts have no request provider or draft input.
  const url = 'https://press.example' + published.path;
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  mkdirSync(file('public'));
  writeFileSync(file('public/search.json'), JSON.stringify({ pages: [published] }));
  writeFileSync(file('public/feed.xml'), '<rss version="2.0"><channel><title>Field notes</title>' +
    '<link>https://press.example/</link><description>Estuary series</description><item><title>' +
    escape(published.title) + '</title><link>' + url + '</link><description>' + escape(published.body) +
    '</description></item></channel></rss>');
  writeFileSync(file('public/sitemap.xml'), '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    '<url><loc>' + url + '</loc></url></urlset>');
  if (mode !== 'dev') build(project, mode);
}

try {
  for (const input of ['published.json', 'proof.json']) copy(input);
  if (native) {
    const css = ['../catalogue/app/studies.css', 'app/press.css'].map(path => readFileSync(join(source, path), 'utf8'));
    writeFileSync(file('press.css'), css.join('\n'));
    execFileSync(resolve(binary), ['export'], { cwd: project, stdio: ['ignore', 2, 2] });
    mkdirSync(file('cache'));
  } else reference();

  if (native || mode === 'export') {
    report.export = await staticServer(file('out'), origin => checkExport(origin, file('out')));
  }
  if (mode !== 'export') {
    // Keep both handles out of the build, process arguments, URL and report.
    const identities = { editor: randomBytes(32).toString('hex'), reader: randomBytes(32).toString('hex') };
    writeFileSync(file('session'), identities.editor, { mode: 0o600 });
    const inspect = async origin => {
      const options = { name, mode, native, project, origin, identities, report };
      if (!native && mode === 'production') artifacts(options);
      await exercise(options);
      if (mode === 'production' || native) report.artifacts = artifacts(options);
    };
    if (native) await serve(resolve(binary), ['serve'], project, inspect);
    else await nextServer(project, mode, '', inspect);
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  rmSync(project, { recursive: true, force: true });
}
