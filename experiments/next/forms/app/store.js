import 'server-only';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { unstable_cache } from 'next/cache';

function database() {
  const file = process.env.STUDIES_DATABASE;
  if (!file) throw Error('Supply the seeded issue database.');
  return file;
}

export function current() {
  const db = new DatabaseSync(database(), { readOnly: true });
  try {
    return db.prepare('SELECT title FROM issues WHERE id = 1').get().title;
  } finally {
    db.close();
  }
}

// A new marker on each cache miss lets the test distinguish a hit from
// a fresh read of the same rows. Drafts never enter this cache.
const list = unstable_cache(async file => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return { render: randomUUID(), titles: db.prepare('SELECT title FROM issues ORDER BY id').all().map(row => row.title) };
  } finally {
    db.close();
  }
}, ['issue-list'], { tags: ['issues'] });

export function issues() {
  return list(database());
}

export function edit(expected, draft) {
  // The test starts a different process for each role.
  if (process.env.FORM_ROLE !== 'editor') return 'denied';
  if (typeof expected !== 'string' || typeof draft !== 'string' ||
      !draft.trim() || Buffer.byteLength(draft.trim()) > 160 || /[\x00-\x1f\x7f]/.test(draft)) return 'invalid';
  const db = new DatabaseSync(database());
  try {
    db.exec('BEGIN IMMEDIATE');
    const title = db.prepare('SELECT title FROM issues WHERE id = 1').get().title;
    if (title === draft.trim()) return 'unchanged';
    if (title !== expected) return 'conflict';
    db.prepare('UPDATE issues SET title = ? WHERE id = 1').run(draft.trim());
    db.exec('COMMIT');
    return 'saved';
  } finally {
    db.close();
  }
}
