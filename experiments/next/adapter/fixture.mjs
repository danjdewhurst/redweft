import { DatabaseSync } from 'node:sqlite';

export const rows = [
  { slug: 'marsh', title: 'Marsh lantern', revision: 1 },
  { slug: 'ridge', title: 'Ridge bell', revision: 1 },
];

export function seed(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec('CREATE TABLE stations(slug TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL) STRICT');
    const insert = db.prepare('INSERT INTO stations VALUES (?, ?, ?)');
    for (const row of rows) insert.run(row.slug, row.title, row.revision);
  } finally {
    db.close();
  }
}
