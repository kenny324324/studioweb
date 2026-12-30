import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

const guide = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/guide" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    excerpt: z.string(),
    date: z.string(),
    updatedDate: z.string().optional(),
    verifiedNote: z.string().optional(),
    author: z.string().default("Kenny"),
    readMin: z.number(),
    category: z.enum(["toilet", "pickup", "mish", "sideprofit", "catchup", "trails", "camping", "dev"]),
    label: z.string(),
    lang: z.enum(["zh-Hant", "en"]).default("zh-Hant"),
  }),
});

export const collections = { guide };
