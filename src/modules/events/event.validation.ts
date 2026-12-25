import { z } from "zod";
import { EVENT_CATEGORIES } from "./event.model";
import { listQueries, slugSchema } from "../content/content.validation";
import { localizedText } from "../../utils/localized";
import { imageRef } from "../../utils/media";
import { dateInput, nonEmptyObject } from "../../utils/validators";

export const createEventBody = z
  .object({
    title: localizedText(3, 200),
    summary: localizedText(10, 300).optional(),
    description: localizedText(10, 10000, true),
    coverImage: imageRef.nullable().optional(),
    location: localizedText(2, 200),
    startDate: dateInput,
    endDate: dateInput.optional(),
    registrationDeadline: dateInput.nullable().optional(),
    category: z.enum(EVENT_CATEGORIES).default("OTHER"),
    slug: slugSchema.optional(),
  })
  .strict()
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { message: "End date must not be before the start date", path: ["endDate"] })
  .refine((v) => !v.registrationDeadline || v.registrationDeadline <= v.startDate, {
    message: "Registration deadline must not be after the start date",
    path: ["registrationDeadline"],
  });

// Partial update: cross-field rules are re-checked against the stored document by the model.
export const updateEventBody = z
  .object({
    title: localizedText(3, 200),
    summary: localizedText(10, 300),
    description: localizedText(10, 10000, true),
    coverImage: imageRef.nullable(),
    location: localizedText(2, 200),
    startDate: dateInput,
    endDate: dateInput,
    registrationDeadline: dateInput.nullable(),
    category: z.enum(EVENT_CATEGORIES),
    slug: slugSchema,
  })
  .partial()
  .strict()
  .refine(nonEmptyObject, "At least one field is required");

export const eventQueries = listQueries(["startDesc", "startAsc", "newest"], {
  category: z.enum(EVENT_CATEGORIES).optional(),
  timeframe: z.enum(["upcoming", "ongoing", "completed"]).optional(),
});
