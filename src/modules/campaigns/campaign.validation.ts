import { z } from "zod";
import { listQueries, slugSchema } from "../content/content.validation";
import { localizedText } from "../../utils/localized";
import { imageRef } from "../../utils/media";
import { dateInput, nonEmptyObject, objectIdSchema } from "../../utils/validators";

// Note what is NOT here: `collectedAmount` and `donationCount`. Only verified payments can change them.
const fields = {
  title: localizedText(3, 200),
  description: localizedText(10, 10000, true),
  targetAmount: z.number().int().min(1).max(10_000_000_000),
  startDate: dateInput,
  endDate: dateInput.nullable(),
  projectId: objectIdSchema.nullable(),
  coverImage: imageRef.nullable(),
  slug: slugSchema,
};

export const createCampaignBody = z
  .object({
    title: fields.title,
    description: fields.description,
    targetAmount: fields.targetAmount,
    startDate: fields.startDate,
    endDate: fields.endDate.optional(),
    projectId: fields.projectId.optional(),
    coverImage: fields.coverImage.optional(),
    slug: fields.slug.optional(),
  })
  .strict()
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { message: "End date must not be before the start date", path: ["endDate"] });

export const updateCampaignBody = z.object(fields).partial().strict().refine(nonEmptyObject, "At least one field is required");

export const campaignQueries = listQueries(["newest", "oldest", "title", "endDate"], {
  open: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});
