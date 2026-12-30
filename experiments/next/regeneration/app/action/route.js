import { revalidatePath, revalidateTag } from 'next/cache';
import { draftMode } from 'next/headers';

// Loopback-only fixture. No application data or user-provided paths.
export async function POST(request) {
  switch (await request.text()) {
    case 'path': revalidatePath('/prints/path'); break;
    case 'tag': revalidateTag('print-tag', { expire: 0 }); break;
    case 'draft': (await draftMode()).enable(); break;
    default: return new Response(null, { status: 400 });
  }
  return new Response(null, { status: 204 });
}
