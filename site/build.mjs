import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import MarkdownIt from 'markdown-it'
import GithubSlugger from 'github-slugger'
import { published } from './releases.mjs'

const project = 'danjdewhurst/redweft'
const repo = 'https://github.com/' + project
const versions = published(process.argv[2]
  ? JSON.parse(readFileSync(process.argv[2], 'utf8'))
  : JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp', 'repos/' + project + '/releases?per_page=100'],
      { maxBuffer: 25e6 })).flat())
const latest = versions[0]?.tag_name
const md = new MarkdownIt()
const escape = md.utils.escapeHtml
const git = (...args) => execFileSync('git', ['-C', join(import.meta.dirname, '..'), ...args], { maxBuffer: 25e6 })
const archive = (tag, ext) => repo + '/archive/refs/tags/' + tag + '.' + ext
const guides = {
  'README.md': 'Overview',
  'docs/start.md': 'Getting started',
  'starter/README.md': 'Starter app',
  'examples/postcards/README.md': 'Postcards',
  'docs/cli.md': 'Local CLI',
  'docs/tracker.md': 'Issue tracker',
  'docs/form-example.md': 'HTML forms',
  'docs/json-example.md': 'JSON requests',
  'docs/request-checks.md': 'Request checks',
  'docs/actions.md': 'OpenAPI and MCP',
  'docs/greeting-tool.md': 'Greeting tool',
  'docs/versions.md': 'Version guide',
  'ROADMAP.md': 'Roadmap',
}

function write(path, data) {
  const target = join('dist', path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, data)
}

const origin = 'https://redweft.ddewhurst.com'
function page(path, title, main) {
  const url = escape(origin + path)
  const label = escape(title) + ' · Redweft'
  const description = 'Inspect routes and run requests offline with Redweft, a web framework for Blood. Browse guides, examples and release downloads.'
  write(path.endsWith('.html') ? path : path + 'index.html', `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${label}</title>
<meta name="description" content="${description}">
${path === '/404.html' ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Redweft">
<meta property="og:title" content="${label}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${origin}/social.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Redweft, web framework for Blood">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${label}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${origin}/social.png">
<meta name="twitter:image:alt" content="Redweft, web framework for Blood">
<meta name="theme-color" content="#0e1220">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32">
<link rel="icon" href="/mark.svg" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="stylesheet" href="/style.css">
</head><body>
<header><a class="brand" href="/"><img src="/mark.svg" alt="">Redweft</a>
<nav>${latest ? `<a href="/docs/${latest}/">Documentation</a><a href="/#examples">Examples</a>` : ''}
<a href="/releases/">Releases</a><a href="${repo}">GitHub ↗</a></nav></header>
<main>${main}</main>
<footer><a href="${repo}/blob/${latest || 'main'}/LICENSE">MIT licence</a><a href="${repo}">GitHub ↗</a></footer>
</body></html>`)
}

rmSync('dist', { recursive: true, force: true })
cpSync(join(import.meta.dirname, 'public'), 'dist', { recursive: true })
for (const file of ['style.css', 'mark.svg', 'weave.svg', '_headers']) write(file, readFileSync(join(import.meta.dirname, file)))
const font = import.meta.dirname + '/node_modules/@fontsource-variable/inter/'
write('inter.woff2', readFileSync(font + 'files/inter-latin-wght-normal.woff2'))
write('inter-license.txt', readFileSync(font + 'LICENSE'))
if (latest) write('_redirects', `/docs /docs/${latest}/ 302\n/docs/ /docs/${latest}/ 302\n`)
page('/404.html', 'Page not found', `<article class="release"><h1>Page not found</h1>
<a href="/releases/">Find a published version</a></article>`)

if (!latest) {
  for (const path of ['/', '/docs/', '/releases/'])
    page(path, 'Releases', `<article class="release"><h1>Redweft</h1>
<p>No releases are currently published.</p><a href="${repo}">View the project on GitHub ↗</a></article>`)
  process.exit(0)
}

const examples = [
  ['README.md', '#quick-start', 'GET /issues', 'Filter issues', 'Send a request from the terminal and check which issues come back.'],
  ['starter/README.md', 'starter/', 'GET /hello', 'Build a greeting card', 'Take a name from an HTML form and return a personalised greeting.'],
  ['examples/postcards/README.md', 'examples/postcards/', 'POST /preview', 'Preview a postcard', 'Correct a draft one field at a time. Use the same validator for HTML and JSON.'],
  ['docs/actions.md', 'actions/', 'MCP', 'Connect an agent', 'Give a reader access to one tool and try it with two sample issues.'],
]
page('/releases/', 'Releases', `<article class="release"><h1>Releases</h1>
${versions.map(({ tag_name: tag, name, published_at, prerelease }) => `
<section><small>${published_at.slice(0, 10)} · ${prerelease ? 'Prerelease' : 'Stable'}</small>
<h2>${escape(name || tag)}</h2><a href="/docs/${tag}/">Documentation</a> ·
<a href="/releases/${tag}/">Notes and downloads</a></section>`).join('')}</article>`)

for (const { tag_name: tag, name, assets, body } of versions) {
  const ref = 'refs/tags/' + tag
  const read = file => git('show', ref + ':' + file)
  const files = git('ls-tree', '-r', '--name-only', ref).toString().trim().split('\n')
  const docs = files.filter(file => file in guides || /^docs\/.*\.md$/.test(file))
  if (tag === latest) page('/', 'Web framework for Blood', `
<section class="hero"><div><a class="version" href="/releases/${latest}/">${latest} ↗</a>
<h1>Redweft</h1>
<p>A web framework for Blood. Find a route, inspect its inputs and run it without starting a server.</p>
<div class="buttons"><a href="/docs/${latest}/#quick-start">Get started →</a>
<a href="${archive(latest, 'zip')}">↓ Source ZIP</a></div></div></section>
<section id="examples"><h2>Examples</h2><div class="examples">
${examples.filter(([file]) => docs.includes(file)).map(([, path, label, title, summary]) => `<a href="/docs/${latest}/${path}">
<span>${label}</span><h3>${title} →</h3>${summary}</a>`).join('')}
</div></section>`)

  const base = '/docs/' + tag + '/'
  const route = file => base + file.replace(/^docs\//, '').replace(/README\.md$/, '').replace(/\.md$/, '/')
  const source = file => repo + '/blob/' + tag + '/' + file
  const images = files.filter(file => /^docs\/.*\.png$/.test(file))
  for (const file of images) write(base + file, read(file))

  function render(markdown, file = 'README.md') {
    const slugger = new GithubSlugger()
    const tokens = md.parse(markdown, {})
    for (const [i, token] of tokens.entries()) {
      if (token.type === 'heading_open')
        token.attrSet('id', slugger.slug(tokens[i + 1].content.replace(/[`*]/g, '')))
      for (const child of token.children ?? []) {
        const attr = child.type === 'image' ? 'src' : 'href'
        const href = child.attrGet(attr)
        if (!href) continue
        const local = href.startsWith(source('')) ? '/' + href.slice(source('').length) : href
        if (/^(?:[a-z]+:|#|\/\/)/i.test(local)) continue
        const { pathname, hash } = new URL(local, 'https://local/' + file)
        const path = pathname.slice(1)
        const url = docs.includes(path) ? route(path) : images.includes(path) ? base + path : source(path)
        child.attrSet(attr, url + hash)
      }
    }
    return md.renderer.render(tokens, md.options, {})
  }

  const links = [...new Set([...Object.keys(guides), ...docs])].filter(file => docs.includes(file))
  for (const file of docs) {
    const text = read(file).toString().replace(
      'git clone ' + repo + '.git', 'git clone --branch ' + tag + ' ' + repo + '.git')
    const content = file === 'README.md'
      ? '# Documentation\n\n' + text.replace(/^!\[.*?\]\(docs\/redweft\.svg\)\s*/, '') : text
    page(route(file), (guides[file] || file) + ' · ' + tag, `<div class="guide">
<aside><strong>${tag}</strong><a href="/releases/">All versions ↗</a>
${links.map(f => `<a href="${route(f)}"${file === f ? ' aria-current="page"' : ''}>${escape(guides[f] || f)}</a>`).join('')}
<a href="/releases/${tag}/">Release notes</a><a href="${source(file)}">View source ↗</a></aside>
<article>${render(content, file)}</article></div>`)
  }

  const downloads = assets.filter(a => a.state === 'uploaded').map(a =>
    `<a href="${repo}/releases/download/${tag}/${encodeURIComponent(a.name)}">${escape(a.name)}</a>`)
  page('/releases/' + tag + '/', tag, `<article class="release">
<a href="/releases/">← All releases</a><h1>${escape(name || tag)}</h1>
<a href="${base}">Documentation</a> · <a href="${repo}/releases/tag/${tag}">GitHub release ↗</a>
<h2>Downloads</h2>
${['zip', 'tar.gz'].map(ext => `<a href="${archive(tag, ext)}">Source (.${ext})</a>`).concat(downloads).join(' · ')}
${render(body || '')}</article>`)
  console.log(`Built ${docs.length} guides for ${tag}`)
}
