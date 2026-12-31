import { listing } from '../walks.js';

export async function GET(context) {
  context.cache.set({ maxAge: 2, swr: 1, tags: ['walks'] });
  const headers = new Headers();
  const result = await listing(context, 'json', headers);
  return result instanceof Response ? result : Response.json(result, { headers });
}
