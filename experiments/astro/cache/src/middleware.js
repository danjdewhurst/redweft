import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware(async (context, next) => {
  const response = await next();
  // Keep browser storage separate from the server's cache in both fixtures.
  response.headers.set('Cache-Control', 'no-store');
  return response;
});
