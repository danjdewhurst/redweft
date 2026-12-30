import { getCollection } from 'astro:content';

export const path = post => `/posts/${post.id}/`;
export async function published() {
  const posts = await getCollection('posts', post => !post.data.draft);
  return posts.sort((a, b) => b.data.published.localeCompare(a.data.published) ||
    a.id.localeCompare(b.id));
}
