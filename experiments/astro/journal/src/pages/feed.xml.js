import rss from '@astrojs/rss';
import { published, path } from '../posts.js';

export async function GET({ site }) {
  return rss({
    title: 'Alder & Reed',
    description: 'Field journal',
    site,
    items: (await published()).map(post => ({
      title: post.data.title,
      description: post.data.summary,
      pubDate: new Date(post.data.published),
      link: path(post),
      categories: post.data.tags,
      content: post.rendered.html,
    })),
  });
}
