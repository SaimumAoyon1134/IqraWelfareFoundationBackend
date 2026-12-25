import { z } from "zod";
import { NEWS_CATEGORIES } from "./news.model";
import { listQueries, slugSchema, tagsSchema } from "../content/content.validation";
import { localizedText } from "../../utils/localized";
import { imageRef } from "../../utils/media";
import { nonEmptyObject, plainText } from "../../utils/validators";

export const createNewsBody = z
  .object({
    title: localizedText(3, 200),
    excerpt: localizedText(10, 300),
    content: localizedText(10, 20000, true),
    featuredImage: imageRef.nullable().optional(),
    category: z.enum(NEWS_CATEGORIES).default("NEWS"),
    author: plainText(2, 100).optional(),
    tags: tagsSchema.optional(),
    slug: slugSchema.optional(),
  })
  .strict();

export const updateNewsBody = createNewsBody.partial().refine(nonEmptyObject, "At least one field is required");

export const newsQueries = listQueries(["newest", "oldest", "title"], { category: z.enum(NEWS_CATEGORIES).optional() });
