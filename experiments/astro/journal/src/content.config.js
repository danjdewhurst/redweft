import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

export const collections = {
  posts: defineCollection({
    loader: glob({ base: './posts', pattern: '**/*.md' }),
    schema: ({ image }) => z.object({
      title: z.string(),
      summary: z.string(),
      published: z.iso.datetime(),
      tags: z.array(z.string()),
      draft: z.boolean().default(false),
      social: image().optional(),
      social_alt: z.string().optional(),
    }),
  }),
};
