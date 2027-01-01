import { forecast } from '../../../../ports.js';

export async function GET(request, { params }) {
  const result = forecast((await params).id, request.nextUrl.searchParams.get('day'));
  if (!result) return new Response(null, { status: 404 });
  const { port: { id, name }, day, tides } = result;
  return Response.json({ id, name, day, tides }, { headers: { 'Cache-Control': 'private, no-store' } });
}
