import { readFileSync } from 'node:fs';

export async function GET(request, { params }) {
  if (request.headers.has('x-test-failure')) throw Error('Gauge feed unavailable');
  if ((await params).station !== '7') return new Response(null, { status: 404 });
  return Response.json({ cm: Number(readFileSync('reading', 'utf8')) });
}
