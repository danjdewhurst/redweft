import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { run } from './servers.mjs';

const before = [
  { id: 1, title: 'Fix keyboard navigation', state: 'open' },
  { id: 2, title: 'Update the handbook', state: 'closed' },
];
const edit = { expected_title: before[0].title, title: '  Fix tab order & focus  ' };
const after = [{ ...before[0], title: 'Fix tab order & focus' }, before[1]];

function seed(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec('CREATE TABLE issues(id INTEGER PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL)');
    for (const { id, title, state } of before) {
      db.prepare('INSERT INTO issues VALUES (?, ?, ?)').run(id, title, state);
    }
  } finally {
    db.close();
  }
}

async function request(origin, status, input, source = origin) {
  const response = await fetch(origin + (input ? '/issues/1/title' : '/issues'), {
    method: input ? 'POST' : 'GET',
    body: input && JSON.stringify(input),
    headers: input && { Origin: source, 'Content-Type': 'application/json' },
    redirect: 'manual', signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type'), /^application\/json\b/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  return response.json();
}

export async function checkEdits({ name, check, start, database, tracker, native, pages, duplicate }) {
  if (name === 'next') seed(database);
  else {
    run(tracker, ['migrate', database], native);
    run(tracker, ['seed', database], native);
  }

  // Hold the same independent connection across the restart. A committed
  // write by another connection changes data_version even if its reply lies.
  const db = new DatabaseSync(database, { readOnly: true });
  const version = () => db.prepare('PRAGMA data_version').get().data_version;
  const rows = () => db.prepare('SELECT * FROM issues ORDER BY id').all().map(row => ({ ...row }));
  try {
    const initial = version();
    await start(async origin => {
      if (pages) await pages(origin);
      await check(name + '.reject', async () => {
        assert.deepEqual(await request(origin, 200), before);
        assert.equal((await request(origin, 403, edit, 'https://other.invalid')).code, 'forbidden');
        assert.equal((await request(origin, 422, { ...edit, title: 7 })).code, 'invalid_body');
        assert.equal((await request(origin, 400, { ...edit, title: ' ' })).field, 'title');
        assert.equal(version(), initial);
        assert.deepEqual(rows(), before);
        return { origin: 403, type: 422, blank: 400, writes: 0 };
      });
      await check(name + '.edit', async () => {
        const reply = await request(origin, 200, edit);
        assert.deepEqual(reply, { id: 1, changed: true });
        assert.deepEqual(rows(), after);
        assert.notEqual(version(), initial);
        return reply;
      });
    });

    const committed = version();
    await start(async origin => {
      await check(name + '.retry', async () => {
        assert.deepEqual(await request(origin, 200), after);
        const reply = await request(origin, 200, edit);
        assert.deepEqual(reply, { id: 1, changed: false });
        if (duplicate) {
          const writer = new DatabaseSync(database);
          try {
            // Commit a second write of the very same row. Neither a GET
            // nor a comparison of the final values can detect this fault.
            writer.exec('INSERT OR REPLACE INTO issues SELECT * FROM issues WHERE id = 1');
          } finally {
            writer.close();
          }
        }
        assert.deepEqual(rows(), after);
        assert.equal(version(), committed, 'A second write committed on retry');
        return reply;
      });
      await check(name + '.conflict', async () => {
        const problem = await request(origin, 409, { ...edit, title: 'Stale replacement' });
        assert.equal(problem.code, 'title_conflict');
        assert.deepEqual(await request(origin, 200), after);
        assert.equal(version(), committed);
        assert.deepEqual(rows(), after);
        return { status: 409, final: rows() };
      });
    });
  } finally {
    db.close();
  }
}
