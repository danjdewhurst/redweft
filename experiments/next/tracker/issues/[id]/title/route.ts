import { json, open } from '../../store';

export const runtime = 'nodejs';

type Edit = { expected_title: string; title: string };

function isEdit(value: unknown): value is Edit {
  return typeof value === 'object' && value !== null && Object.keys(value).length === 2
    && 'expected_title' in value && typeof value.expected_title === 'string'
    && 'title' in value && typeof value.title === 'string';
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  // One trusted local role for the entire fixture, as in tracker.local.
  if (process.env.STUDIES_ROLE !== 'editor' || req.headers.get('origin') !== 'http://127.0.0.1:' + process.env.PORT) {
    return json({ code: 'forbidden' }, 403);
  }
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json({ code: 'unsupported_media_type' }, 415);
  }
  const { id } = await params;
  if (!/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) {
    return json({ code: 'invalid_field', field: 'id' }, 400);
  }
  const input: unknown = await req.json().catch(() => null);
  if (!isEdit(input)) return json({ code: 'invalid_body' }, 422);
  const title = input.title.trim();
  if (!title || Buffer.byteLength(title) > 160 || /[\x00-\x1f\x7f]/.test(input.title)) {
    return json({ code: 'invalid_field', field: 'title' }, 400);
  }

  const db = open();
  try {
    db.exec('BEGIN IMMEDIATE');
    const row = db.prepare('SELECT title FROM issues WHERE id = ?').get(id);
    if (!row) return json({ code: 'issue_not_found' }, 404);
    const changed = row.title !== title;
    if (changed) {
      if (row.title !== input.expected_title) return json({ code: 'title_conflict' }, 409);
      db.prepare('UPDATE issues SET title = ? WHERE id = ?').run(title, id);
      db.exec('COMMIT');
    }
    return json({ id: Number(id), changed });
  } finally {
    // Closing rolls back rejected edits and retries.
    db.close();
  }
}
