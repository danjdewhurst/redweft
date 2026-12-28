import { published } from './releases.mjs'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const pages = readdirSync('dist', { recursive: true }).filter((path) => path.endsWith('.html'))
test('all local pages, images and section links resolve', () => {
  assert.ok(pages.includes('releases/index.html'))
  const broken = new Set()
  for (const page of pages) {
    const html = readFileSync('dist/' + page, 'utf8')
    for (const [, link] of html.matchAll(/(?:href|src)="([/#][^"]*)"/g)) {
      const { pathname, hash } = new URL(link, 'https://local/' + page)
      const target = 'dist' + pathname + (pathname.endsWith('/') ? 'index.html' : '')
      if (
        !existsSync(target) ||
        (hash && !readFileSync(target, 'utf8').includes(`id="${hash.slice(1)}"`))
      )
        broken.add(link)
    }
  }
  assert.deepEqual([...broken], [])
})

test('every version offers matching source downloads and documentation', () => {
  const tags = readdirSync('dist/docs').filter(name => name !== 'index.html')
  if (!tags.length) assert.match(readFileSync('dist/index.html', 'utf8'), /No releases/)
  const index = readFileSync('dist/releases/index.html', 'utf8')
  for (const tag of tags) {
    assert.ok(index.includes(`href="/releases/${tag}/"`))
    const notes = readFileSync(`dist/releases/${tag}/index.html`, 'utf8')
    assert.ok(notes.includes(`href="/docs/${tag}/"`))
    for (const ext of ['zip', 'tar.gz'])
      assert.ok(notes.includes(`/archive/refs/tags/${tag}.${ext}"`))
  }
})

test('publication time selects the default, including alphas and excluding drafts', () => {
  const release = { tag_name: 'v0.1.0-alpha.9', published_at: '2026-12-27', prerelease: true }
  const next = { ...release, tag_name: 'v0.1.0-alpha.16', published_at: '2026-12-28' }
  assert.deepEqual(published([
    release, { ...next, draft: true }, { ...next, tag_name: 'preview' }, next,
  ]), [next, release])
  assert.deepEqual(published([]), [])
})

test('canonical URLs and social cards use the public domain', () => {
  const origin = 'https://redweft.ddewhurst.com'
  for (const file of pages) {
    const html = readFileSync('dist/' + file, 'utf8')
    const url = origin + '/' + file.replace(/index\.html$/, '')
    if (file !== '404.html') assert.ok(html.includes(`rel="canonical" href="${url}"`))
    assert.ok(html.includes(`property="og:url" content="${url}"`))
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'))
    for (const key of ['og:image', 'twitter:image'])
      assert.ok(html.includes(`"${key}" content="${origin}/social.png"`))
  }
})

test('preview and app icons have the declared dimensions', () => {
  function size(path) {
    const png = readFileSync('dist' + path)
    return png.readUInt32BE(16) + 'x' + png.readUInt32BE(20)
  }
  assert.equal(size('/social.png'), '1200x630')
  assert.equal(size('/apple-touch-icon.png'), '180x180')
  const { icons } = JSON.parse(readFileSync('dist/site.webmanifest'))
  assert.ok(icons.some(icon => icon.purpose === 'maskable'))
  for (const icon of icons) assert.equal(size(icon.src), icon.sizes)
})
