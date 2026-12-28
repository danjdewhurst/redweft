import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

test('withdrawing releases leaves only examples the remaining tag supports', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'redweft-'))
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_DIR: join(cwd, '.git'), GIT_WORK_TREE: cwd }
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...args], { cwd, env })
  git('init', '-q')
  writeFileSync(join(cwd, 'README.md'), '## Quick start')
  git('add', 'README.md')
  git('commit', '-qm', 'First guide')
  git('tag', 'v0.1.0-alpha.1')
  mkdirSync(join(cwd, 'docs'))
  writeFileSync(join(cwd, 'docs/actions.md'), '# Publish selected actions')
  git('add', 'docs/actions.md')
  git('commit', '-qm', 'Add actions')
  git('tag', 'v0.1.0-alpha.7')
  mkdirSync(join(cwd, 'starter'))
  writeFileSync(join(cwd, 'starter/README.md'), '# A greeting card in Blood')
  git('add', 'starter/README.md')
  git('commit', '-qm', 'Add the starter')
  git('tag', 'v0.1.0-alpha.16')
  mkdirSync(join(cwd, 'examples/postcards'), { recursive: true })
  writeFileSync(join(cwd, 'examples/postcards/README.md'), '# Postcards\n\n[Start](../../README.md#quick-start)')
  git('add', 'examples/postcards/README.md')
  git('commit', '-qm', 'Add Postcards')
  git('tag', 'v0.1.0-alpha.26')
  for (const alpha of [26, 16, 7, 1, 0]) {
    const tag = 'v0.1.0-alpha.' + alpha
    const releases = alpha ? [{ tag_name: tag, published_at: '2026-12-27', assets: [] }] : []
    writeFileSync(join(cwd, 'fixture.json'), JSON.stringify(releases))
    execFileSync(process.execPath, [join(import.meta.dirname, 'build.mjs'), 'fixture.json'], { cwd, env })
    const home = readFileSync(join(cwd, 'dist/index.html'), 'utf8')
    assert.equal(home.includes('Connect an agent'), alpha >= 7)
    assert.equal(home.includes('Preview a postcard'), alpha === 26)
    if (alpha) {
      const prefix = `/docs/${tag}/`
      const overview = readFileSync(join(cwd, 'dist', prefix, 'index.html'), 'utf8')
      assert.equal(overview.includes('>Postcards</a>'), alpha === 26)
      if (alpha === 26) {
        assert.ok(home.includes(`href="${prefix}examples/postcards/"`))
        const guide = readFileSync(join(cwd, 'dist', prefix, 'examples/postcards/index.html'), 'utf8')
        assert.ok(guide.includes(`href="${prefix}#quick-start"`))
      }
    }
    assert.equal(home.includes('Build a greeting card'), alpha >= 16)
    assert.equal(home.includes('Filter issues'), alpha !== 0)
    assert.equal(home.includes('Source ZIP'), alpha !== 0)
    if (!alpha) assert.match(home, /No releases/)
  }
})
