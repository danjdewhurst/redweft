export async function GET(request, { params }) {
  const { slug } = await params;
  const url = new URL(request.url);
  return Response.json({
    slug, method: request.method, url: url.pathname, query: url.search.slice(1),
    sent: await request.text() === 'a+b=2&card=ebb',
  }, { headers: { 'X-Handler': 'target' } });
}

export { GET as POST };
