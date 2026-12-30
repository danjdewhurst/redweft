import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

function compare(...args) {
  const result = spawnSync(process.execPath, ['compare.mjs', ...args], {
    cwd: import.meta.dirname, encoding: 'utf8', timeout: 240_000,
  });
  assert.ifError(result.error);
  return result;
}

for (const mode of ['export', 'dev', 'production']) {
  test(mode, () => {
    const { status, stdout, stderr } = compare(mode);
    assert.equal(status, 0, stderr);
    assert.doesNotMatch(stderr, /^FAIL/m);
    const report = JSON.parse(stdout);
    assert.equal(report.version, 1);
    assert.equal(report.mode, mode);
    for (const name of ['next', 'redweft']) {
      const entry = key => report.scenarios[name + '.' + key];
      assert.equal(entry('retired-route').status, 404);
      for (const width of [320, 1280]) {
        assert.equal(entry('direct.' + width)['/prints/ebb/'].status, 200);
        assert.equal(entry('soft.' + width).keptNotes, true);
        assert.equal(entry('soft.' + width).focus, name === 'next' ? 'body' : 'main');
      }
      if (mode === 'export') {
        assert.equal(entry('edit'), undefined);
        assert.match(report.unsupported[0], /persistent edit/);
      } else {
        assert.equal(entry('reject').writes, 0);
        assert.equal(entry('edit').changed, true);
        assert.equal(entry('shutdown').writes, 0);
        assert.equal(entry('retry').changed, false);
        assert.equal(entry('conflict').status, 409);
      }
    }
  });
}

for (const [mode, fault, scenario, reason] of [
  ['export', 'stale-route', 'retired-route', 'Expected /prints/retired/ to be absent'],
  ['dev', 'shutdown-write', 'shutdown', 'A second write committed during shutdown'],
  ['production', 'duplicate-write', 'retry', 'A second write committed on retry'],
]) {
  test(fault, () => {
    const { status, stdout, stderr } = compare(mode, '--inject=' + fault);
    assert.equal(status, 1, stderr);
    assert.equal(stdout, '');
    assert.ok(stderr.includes(`FAIL ${mode}/redweft.${scenario}: ${reason}`), stderr);
  });
}

test('invalid combination', () => {
  const { status, stdout, stderr } = compare('export', '--inject=duplicate-write');
  assert.equal(status, 2);
  assert.equal(stdout, '');
  assert.match(stderr, /^node compare\.mjs /);
});
