import { probe } from '../refuse.mjs';

export function GET() {
  return Response.json(probe);
}

// As in #301, a form can fail before middleware or during session finalization.
export async function POST({ request, session }) {
  probe.forms++;
  if (request.headers.get('X-Test-Access') !== 'edit') return new Response(null, { status: 403 });
  const data = await request.formData();
  if (data.get('save') === 'yes') session.set('walk', 'Reed beds');
  return new Response(null, { status: 204 });
}
