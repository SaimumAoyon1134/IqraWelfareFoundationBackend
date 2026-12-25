import { z } from "zod";
import { ACTIVITY_CATEGORIES } from "./activity.model";
import { listQueries, slugSchema } from "../content/content.validation";
import { localizedList, localizedText } from "../../utils/localized";
import { imageRef } from "../../utils/media";
import { dateInput, nonEmptyObject } from "../../utils/validators";

export const createActivityBody = z
  .object({
    title: localizedText(3, 200),
    summary: localizedText(10, 300),
    description: localizedText(10, 10000, true),
    category: z.enum(ACTIVITY_CATEGORIES),
    coverImage: imageRef.nullable().optional(),
    gallery: z.array(imageRef).max(12).optional(),
    location: localizedText(2, 200).optional(),
    activityDate: dateInput.nullable().optional(),
    beneficiaries: z.number().int().min(0).max(100_000_000).nullable().optional(),
    impactSummary: localizedText(10, 2000, true).optional(),
    objectives: localizedList(10, 300).optional(),
    expectedImpact: localizedList(10, 300).optional(),
    featuredOnHome: z.boolean().optional(),
    slug: slugSchema.optional(),
  })
  .strict();

export const updateActivityBody = createActivityBody.partial().refine(nonEmptyObject, "At least one field is required");

export const activityQueries = listQueries(["newest", "oldest", "title", "activityDate"], {
  category: z.enum(ACTIVITY_CATEGORIES).optional(),
  featured: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});
