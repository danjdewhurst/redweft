import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

test('withdrawing releases leaves only examples the remaining tag supports', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'redweft-'))
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  for (const alpha of [7, 1, 0]) {
    const tag = 'v0.1.0-alpha.' + alpha
    const releases = alpha ? [{ tag_name: tag, published_at: '2026-12-27', assets: [] }] : []
    writeFileSync(join(cwd, 'fixture.json'), JSON.stringify(releases))
    execFileSync(process.execPath, [join(import.meta.dirname, 'build.mjs'), 'fixture.json'], { cwd })
    const home = readFileSync(join(cwd, 'dist/index.html'), 'utf8')
    assert.equal(home.includes('Connect an agent'), alpha === 7)
    assert.ok(!home.includes('Build a greeting card'))
    assert.equal(home.includes('Filter issues'), alpha !== 0)
    assert.equal(home.includes('Source ZIP'), alpha !== 0)
    if (!alpha) assert.match(home, /No releases/)
  }
})
