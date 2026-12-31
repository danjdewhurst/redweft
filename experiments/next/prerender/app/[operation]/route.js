import { writeFileSync } from 'node:fs';
import { revalidateTag } from 'next/cache';

// Test data only. A synthetic role header cannot authenticate a user.
export async function POST(request, { params }) {
  if (request.headers.get('origin') !== 'http://' + request.headers.get('host') ||
      request.headers.get('x-role') !== 'editor') return new Response(null, { status: 403 });
  switch ((await params).operation) {
    case 'adjust': writeFileSync('stock.txt', '8'); break;
    case 'publish': revalidateTag('stock', { expire: 0 }); break;
    default: return new Response(null, { status: 404 });
  }
  return new Response(null, { status: 204 });
}
