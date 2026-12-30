import { readFile, glob as files } from "node:fs/promises";
import { resolve } from "node:path";
import { defineCollection, reference } from "astro:content";
import { file, glob, type Loader } from "astro/loaders";
import { parseFrontmatter } from "astro/markdown";
import { z } from "astro/zod";

const id = z.string().regex(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/);
const authors = defineCollection({
  loader: file("./fixtures/authors.yaml"),
  schema: z.object({ id, name: z.string().trim().min(1), draft: z.boolean().default(false) }),
});

const base = "fixtures/posts";
const markdown = glob({ base, pattern: "**/*.md", generateId: ({ data }) => String(data.id) });

// This fixture does not enable an MDX integration. Use Astro's Markdown renderer for
// the literal subset in this fixture. No imports, JSX or expressions run.
const postsLoader: Loader = {
  name: "fixture-posts",
  async load(context) {
    await markdown.load(context);
    const { store, parseData, renderMarkdown } = context;
    for await (const filePath of files(base + "/**/*.mdx")) {
      const source = await readFile(filePath, "utf8");
      const { frontmatter, content: body } = parseFrontmatter(source);
      const id = String(frontmatter.id);
      const data = await parseData({ id, data: frontmatter, filePath: resolve(filePath) });
      if (store.has(id)) throw new Error(`${filePath}: duplicate id in ${store.get(id)?.filePath}`);
      store.set({ id, data, body, filePath, rendered: await renderMarkdown(body) });
    }
  },
};

const posts = defineCollection({
  loader: postsLoader,
  schema: z.object({
    id,
    title: z.string().trim().min(1),
    author: reference("authors"),
    published: z.iso.date(),
    topic: z.string().trim().min(1).default("tides"),
    draft: z.boolean().default(false),
  }),
});

export const collections = { authors, posts };
