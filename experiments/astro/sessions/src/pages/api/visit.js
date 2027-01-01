// A GET that saves. Its session write can fail after the middleware ran.
export const prerender = false;

export async function GET({ request, session }) {
  if (request.headers.get('x-test-access') !== 'edit') return new Response(null, { status: 403 });
  session.set('visits', (await session.get('visits') ?? 0) + 1);
  return new Response('Welcome back');
}
