import { writeFileSync } from 'node:fs';
import { revalidatePath, revalidateTag } from 'next/cache';
import { version as react } from 'react';
import { version as reactDom } from 'react-dom';
import { printData, record, source } from '../data';

export async function GET() {
  return Response.json({ react, reactDom, origin: performance.timeOrigin });
}

// Disposable loopback fixture. All local callers are synthetic editors.
export async function POST(request) {
  if (request.headers.get('origin') !== 'http://' + request.headers.get('host')) {
    return new Response(null, { status: 403 });
  }
  const { kind, caption } = await request.json();
  const prints = source();
  switch (kind) {
    case 'source':
      if (typeof caption !== 'string' || Buffer.byteLength(caption) > 48) return new Response(null, { status: 400 });
      writeFileSync('prints.json', JSON.stringify({ ...prints, ebb: caption }));
      break;
    case 'path': revalidatePath('/gallery'); break;
    case 'tag': revalidateTag('print-ebb', { expire: 0 }); break;
    case 'edit':
      if (!['Swell', 'Revised'].includes(prints.ebb)) return new Response(null, { status: 409 });
      if (prints.ebb !== 'Revised') {
        writeFileSync('prints.json', JSON.stringify({ ...prints, ebb: 'Revised' }));
        record('writes');
      }
      revalidateTag('print-ebb', { expire: 0 });
      return Response.json(await printData('ebb'));
    default: return new Response(null, { status: 400 });
  }
  return new Response(null, { status: 204 });
}
