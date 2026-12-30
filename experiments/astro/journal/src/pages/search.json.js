import { published, path } from '../posts.js';

// Application code. Astro does not supply the journal's search index.
export async function GET() {
  return Response.json((await published()).map(post => ({
    path: path(post), title: post.data.title, body: post.body,
  })));
}
