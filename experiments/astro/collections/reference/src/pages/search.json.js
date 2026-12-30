import { published } from "../posts.js";

export async function GET() {
  const pages = (await published()).map(({ post, url }) => ({
    path: url, title: post.data.title, body: post.body,
  }));
  return Response.json({ pages });
}
