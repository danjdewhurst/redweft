import { readFile } from "node:fs/promises";
import { defineLiveCollection } from "astro:content";
import { z } from "astro/zod";

// A fresh read on each call. No credentials, remote fallback or global clock.
async function sample() {
  const data = JSON.parse(await readFile("fixtures/current.json", "utf8"));
  return { id: "east", data };
}

export const collections = {
  gauges: defineLiveCollection({
    loader: {
      name: "fixture-gauges",
      loadEntry: async ({ filter }) => filter.id === "east" ? sample() : undefined,
      loadCollection: async () => ({ entries: [await sample()] }),
    },
    schema: z.object({ level: z.string().min(1), sampled: z.int().nonnegative() }),
  }),
};
