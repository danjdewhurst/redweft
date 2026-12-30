import 'server-only';

import { DatabaseSync } from 'node:sqlite';
import { unstable_cache } from 'next/cache';
import type { Result, Station } from './shared';

function database() {
  const file = process.env.STATION_DATABASE;
  if (!file) throw new Error('Set STATION_DATABASE to a seeded station file.');
  return file;
}

export function readStations(file = database()): Station[] {
  const db = new DatabaseSync(file);
  try {
    // Strip the SQLite row prototypes before crossing a component boundary.
    const rows = db.prepare('SELECT slug, title, revision FROM stations ORDER BY slug').all();
    return rows.map(({ slug, title, revision }) => ({
      slug: String(slug), title: String(title), revision: Number(revision),
    }));
  } finally {
    db.close();
  }
}

// Each synthetic database has its own cache entry, even across local restarts.
const cached = unstable_cache(async (file: string) => readStations(file), ['stations'], { tags: ['stations'] });
export function stations() {
  return cached(database());
}

export function rename(slug: string, revision: number, title: unknown): Result {
  // A single trusted role for this local fixture. Never accept a role from a caller.
  if (process.env.STATION_ROLE !== 'editor') return 'forbidden';
  if (typeof slug !== 'string' || !/^[a-z]+$/.test(slug) ||
      !Number.isSafeInteger(revision) || revision < 1 ||
      typeof title !== 'string' || !title.trim() || title.length > 64 || /[\x00-\x1f\x7f]/.test(title)) {
    return 'invalid';
  }
  const db = new DatabaseSync(database());
  try {
    db.exec('BEGIN IMMEDIATE');
    const current = db.prepare('SELECT title, revision FROM stations WHERE slug = ?').get(slug);
    if (!current) return 'invalid';
    if (current.title === title.trim() && (current.revision === revision || current.revision === revision + 1)) {
      return 'unchanged';
    }
    if (current.revision !== revision) return 'conflict';
    db.prepare('UPDATE stations SET title = ?, revision = revision + 1 WHERE slug = ?').run(title.trim(), slug);
    db.exec('COMMIT');
    return 'saved';
  } finally {
    // Closing rolls back a rejected or repeated edit.
    db.close();
  }
}
