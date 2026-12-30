import rss from "@astrojs/rss";
import { published } from "../posts.js";

export async function GET({ site }) {
  return rss({
    title: "Harbour", description: "Field notes", site,
    items: (await published()).map(({ post, url }) => ({
      title: post.data.title, link: url, pubDate: new Date(post.data.published),
    })),
  });
}
