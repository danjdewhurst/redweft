async function handle(request) {
  // The target checks its own ticket. Neither the matched path nor
  // the explanatory office header grants permission to read a proof.
  if (request.cookies.get('ticket')?.value !== 'ink') return new Response('No ticket', { status: 403 });
  return Response.json({ office: request.headers.get('x-office'), method: request.method,
    colour: request.nextUrl.searchParams.get('colour'), bytes: (await request.arrayBuffer()).byteLength });
}
export const GET = handle;
export const POST = handle;
