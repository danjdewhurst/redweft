import { json, open } from './store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET() {
  const db = open();
  try {
    return json(db.prepare('SELECT id, title, state FROM issues ORDER BY id').all());
  } finally {
    db.close();
  }
}
