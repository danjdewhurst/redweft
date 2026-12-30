import { getCollection, getEntry } from "astro:content";

export async function published(topic) {
  const posts = [];
  for (const post of await getCollection("posts")) {
    const author = await getEntry(post.data.author);
    if (!author || author.data.draft) throw new Error(`${post.filePath}: author must reference an existing author who is published`);
    if (post.data.draft || (topic && post.data.topic !== topic)) continue;
    posts.push({ post, author: author.data.name, url: `/posts/${post.id}/` });
  }
  return posts.sort(({ post: a }, { post: b }) =>
    b.data.published.localeCompare(a.data.published) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
