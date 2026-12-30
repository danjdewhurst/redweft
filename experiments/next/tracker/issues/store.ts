import { DatabaseSync } from 'node:sqlite';

export function open() {
  const file = process.env.STUDIES_DATABASE;
  if (!file) throw new Error('Set STUDIES_DATABASE to a seeded fixture.');
  return new DatabaseSync(file);
}

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
