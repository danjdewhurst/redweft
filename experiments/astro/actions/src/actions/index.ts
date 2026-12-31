import { ActionError, defineAction, type ActionAPIContext } from 'astro:actions';
import { z } from 'astro/zod';
import { studio } from '../store';

const input = z.object({
  expected: z.string(),
  caption: z.string().trim().min(1, 'Enter a caption.'),
  featured: z.boolean(),
});

async function save(edit: z.infer<typeof input>, { request, url, cache }: ActionAPIContext) {
  if (request.headers.get('origin') !== url.origin || request.headers.get('x-test-role') !== 'editor') {
    throw new ActionError({ code: 'FORBIDDEN', message: 'Editor access required.' });
  }
  if (request.headers.has('x-test-outage')) {
    throw new ActionError({ code: 'SERVICE_UNAVAILABLE', message: 'Studio unavailable. Try again.' });
  }
  const row = studio.rows[0];
  if (row.caption === edit.caption && row.featured === edit.featured) return row;
  if (row.revision !== edit.expected) {
    throw new ActionError({ code: 'CONFLICT', message: 'Print changed. Copy your draft before opening the current label.' });
  }
  studio.writes++;
  const saved = { slug: row.slug, caption: edit.caption, featured: edit.featured, revision: String(studio.writes + 1) };
  studio.rows[0] = saved;
  await cache.invalidate({ tags: ['print-' + row.slug] });
  return saved;
}

export const server = {
  label: defineAction({ accept: 'form', input, handler: save }),
  save: defineAction({ accept: 'json', input, handler: save }),
};
