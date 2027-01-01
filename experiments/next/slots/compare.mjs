import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { expected } from './expected.mjs';
import { build, nextServer, serve } from '../servers.mjs';

const [name, binary] = process.argv.slice(2);
const native = name === 'redweft';
if (native ? !binary || process.argv.length !== 4 : name !== 'next' || process.argv.length !== 3) {
  console.error('usage  node slots/compare.mjs next | redweft PATH_TO_SERVER');
  process.exit(2);
}
const root = import.meta.dirname, require = createRequire(import.meta.url);
const { engines, dependencies } = require('../package.json');
assert.equal(process.versions.node, engines.node);
const project = mkdtempSync(join(root, '../.run-'));
const report = { version: 1, name, node: process.versions.node, cases: {} };
const wrong = [];
function record(label, found) {
  report.cases[label] = found;
  try { assert.deepEqual(found, expected[name][label], label); } catch (error) { wrong.push(error.message); }
}

// What a reader sees: the address, the title, each part of the page, the typed text and the focus.
const look = page => page.evaluate(() => {
  const text = selector => [...document.querySelectorAll(selector)].filter(node => node.checkVisibility()).map(node => node.innerText.trim().replace(/\s+/g, ' ')).join(' / ') || 'none';
  const typed = [...document.querySelectorAll('input')].filter(node => node.value && node.checkVisibility()).map(node => node.labels[0].textContent.trim() + ' ' + node.value);
  const at = document.activeElement;
  return {
    path: location.pathname, title: document.title, heading: text('h1, main p, main li'), tray: text('aside'), sheet: text('dialog[open]'),
    typed: typed.join(', ') || 'none',
    focus: ['body', 'main', 'dialog'].includes(at.localName) ? at.localName : at.innerText?.trim() || at.labels?.[0].textContent.trim(),
  };
});
const brief = ({ path, title, heading, tray, sheet, typed, focus }) =>
  `${path} "${title}" main: ${heading}; tray: ${tray}; sheet: ${sheet}; typed: ${typed}; focus: ${focus}`;

let browser;
async function open(origin, javaScriptEnabled = true) {
  const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 1024, height: 720 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  let documents = 0;
  const errors = [];
  page.on('request', request => { if (request.isNavigationRequest()) documents++; });
  page.on('pageerror', error => errors.push(error.message));
  // Wait up to six seconds for the expected view. Then look again five times in 300 ms, and
  // record any other view. A later change is not seen.
  async function settle(wanted) {
    await page.waitForLoadState('networkidle');
    const view = async () => brief(await look(page).catch(() => ({})));
    for (let i = 0; i < 60; i++, await page.waitForTimeout(100)) {
      if (await view() !== wanted) continue;
      for (let j = 0; j < 5; j++) {
        await page.waitForTimeout(60);
        const now = await view();
        if (now !== wanted) return now;
      }
      return wanted;
    }
    return (wanted ? 'after the limit: ' : '') + await view();
  }
  const steps = {
    go: async path => { await page.goto(origin + path); },
    // The keyboard opens a link, so the focus is real. The sheet is modal, so its link comes first.
    link: async text => {
      const sheet = page.locator('dialog[open]'), scope = await sheet.count() ? sheet : page;
      await scope.getByRole('link', { name: text, exact: true }).focus();
      await page.keyboard.press('Enter');
    },
    fill: async label => { await page.getByLabel(label).fill({ Notes: 'ask about frost', Find: 'red', Grams: '40' }[label]); },
    close: async () => { await page.getByRole('button', { name: 'Close' }).click(); },
    escape: async () => { await page.keyboard.press('Escape'); },
    back: async () => { await page.goBack(); },
    forward: async () => { await page.goForward(); },
    refresh: async () => { await page.reload(); },
  };
  return {
    page, errors, settle, close: () => context.close(),
    async step(action, value, line) {
      const before = documents;
      await steps[action](value);
      const start = `${action}${value ? ' ' + value : ''} → `;
      const seen = await settle(line?.slice(start.length).replace(/; (same|new) document$/, ''));
      return `${start}${seen}; ${documents === before ? 'same document' : 'new document'}`;
    },
  };
}

// Each trail is one reader in a new browser context. Every step records the complete view.
const trails = {
  'direct entry, list': [['go', '/seeds/'], ['fill', 'Notes'], ['fill', 'Find'], ['refresh']],
  'direct entry, detail': [['go', '/seeds/poppy/']],
  'direct entry, pick': [['go', '/seeds/pick/poppy/']],
  'direct entry, no such page': [['go', '/seeds/poppy/more/']],
  'pick beside the list': [
    ['go', '/seeds/'], ['fill', 'Notes'], ['fill', 'Find'], ['link', 'Pick Poppy'], ['fill', 'Grams'], ['link', 'Pick Lupin'],
    ['back'], ['back'], ['forward'], ['refresh'], ['back'],
  ],
  'sheet over the list': [
    ['go', '/seeds/'], ['fill', 'Notes'], ['fill', 'Find'], ['link', 'Pick Poppy'], ['fill', 'Grams'], ['link', 'Lupin'],
    ['close'], ['forward'], ['back'], ['link', 'Lupin'], ['escape'],
  ],
  'refresh with the sheet open': [['go', '/seeds/'], ['fill', 'Find'], ['link', 'Poppy'], ['refresh'], ['back'], ['forward']],
  'link inside the sheet': [['go', '/seeds/'], ['fill', 'Find'], ['link', 'Poppy'], ['link', 'See Lupin'], ['back'], ['back']],
  'pick inside the sheet': [['go', '/seeds/'], ['fill', 'Find'], ['link', 'Lupin'], ['link', 'Pick Lupin'], ['back'], ['back']],
  'pick from the full page': [['go', '/seeds/poppy/'], ['link', 'Pick Poppy'], ['back'], ['refresh']],
  'leave with a pick': [['go', '/seeds/'], ['link', 'Pick Poppy'], ['link', 'Start'], ['link', 'All seeds'], ['back'], ['back']],
  'visit from outside': [['go', '/'], ['fill', 'Notes'], ['link', 'Seed of the week'], ['back'], ['link', 'All seeds'], ['link', 'Seed of the week'], ['back'], ['back']],
};
async function inspect(origin) {
  for (const [label, trail] of Object.entries(trails)) {
    const reader = await open(origin), seen = [];
    for (const [action, value] of trail) seen.push(await reader.step(action, value, expected[name][label]?.[seen.length]));
    record(label, seen);
    assert.deepEqual(reader.errors, [], label + ': script errors');
    await reader.close();
  }
  for (const path of ['/seeds/', '/seeds/poppy/', '/seeds/pick/poppy/']) {
    const reader = await open(origin, false);
    record('no scripts, ' + path, [await reader.step('go', path, expected[name]['no scripts, ' + path]?.[0])]);
    await reader.close();
  }
  const statuses = {};
  for (const path of ['/seeds/', '/seeds/poppy/', '/seeds/pick/poppy/', '/seeds/thistle/', '/seeds/pick/thistle/', '/seeds/constructor/', '/seeds/pick/constructor/', '/seeds/poppy/more/'])
    statuses[path] = (await fetch(origin + path)).status;
  record('statuses', statuses);
  await shots(origin);
}
// Pictures for a reader of the report. Set SLOT_SHOTS to an existing folder to keep them.
async function shots(origin) {
  const folder = process.env.SLOT_SHOTS;
  if (!folder) return;
  for (const width of [320, 1280]) {
    const reader = await open(origin);
    await reader.page.setViewportSize({ width, height: 760 });
    await reader.step('go', '/seeds/');
    await reader.step('link', 'Pick Poppy');
    await reader.page.screenshot({ path: join(folder, `slots-${name}-tray-${width}.png`) });
    await reader.step('link', 'Lupin');
    await reader.page.screenshot({ path: join(folder, `slots-${name}-sheet-${width}.png`) });
    await reader.close();
  }
}

try {
  for (const folder of native ? ['templates'] : ['app', 'seeds.js', 'next.config.mjs']) cpSync(join(root, folder), join(project, folder), { recursive: true });
  browser = await chromium.launch({ channel: 'chrome' });
  report.browser = browser.version();
  if (native) {
    cpSync(join(root, 'app/drawer.css'), join(project, 'drawer.css'));
    await serve(resolve(binary), [], project, inspect);
  } else {
    writeFileSync(join(project, 'package.json'), '{"private":true}');
    report.next = dependencies.next;
    build(project, 'server');
    await nextServer(project, 'start', '', inspect);
  }
  // A slot without a default: what each side says about an address that the slot does not match.
  rmSync(join(project, native ? 'templates/seeds/@tray/default.md' : 'app/seeds/@tray/default.jsx'));
  if (native) {
    await serve(resolve(binary), [], project, async origin => record('no default for the tray', {
      '/seeds/': (await fetch(origin + '/seeds/')).status, '/seeds/pick/poppy/': (await fetch(origin + '/seeds/pick/poppy/')).status,
    }));
  } else {
    const bin = require.resolve('next/dist/bin/next');
    const result = spawnSync(process.execPath, [bin, 'build'], { cwd: project, encoding: 'utf8', timeout: 180_000 });
    const reasons = (result.stdout + result.stderr).split('\n').map(line => line.trim()).filter(line => line.includes('default.tsx in'));
    record('no default for the tray', { build: result.status, reasons });
  }
} finally {
  await browser?.close();
  rmSync(project, { recursive: true, force: true });
}
console.log(JSON.stringify(report, null, 2));
if (wrong.length) { console.error(wrong.join('\n')); process.exitCode = 1; }
