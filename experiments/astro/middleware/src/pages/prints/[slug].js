// This check belongs in the operation, even on a direct call.
export async function GET({ params, locals, cookies }) {
  locals.trail.push('endpoint');
  await new Promise(resolve => setTimeout(resolve, 8));
  if (params.slug !== 'weir') return new Response('Unknown print', { status: 404 });
  if (cookies.get('ticket')?.value !== 'print') return new Response('Ticket required', { status: 403 });
  return Response.json({ id: locals.id, print: 'Weir', trail: locals.trail.join(',') });
}
