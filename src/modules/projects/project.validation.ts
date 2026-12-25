import { z } from "zod";
import { PROJECT_CATEGORIES, PROJECT_STATUSES } from "./project.model";
import { listQueries, slugSchema } from "../content/content.validation";
import { localizedList, localizedText } from "../../utils/localized";
import { imageRef } from "../../utils/media";
import { dateInput, nonEmptyObject } from "../../utils/validators";

// Note what is NOT here: `collectedAmount`. The schema is strict, so a client that sends it gets a 422.
export const createProjectBody = z
  .object({
    title: localizedText(3, 200),
    description: localizedText(10, 10000, true),
    coverImage: imageRef.nullable().optional(),
    category: z.enum(PROJECT_CATEGORIES).default("OTHER"),
    location: localizedText(2, 200).optional(),
    startDate: dateInput.nullable().optional(),
    expectedEndDate: dateInput.nullable().optional(),
    status: z.enum(PROJECT_STATUSES).default("PLANNING"),
    targetAmount: z.number().int().min(0).max(10_000_000_000).default(0),
    beneficiaries: z.number().int().min(0).max(100_000_000).nullable().optional(),
    objectives: localizedList(10, 300).optional(),
    progress: z.number().int().min(0).max(100).default(0),
    slug: slugSchema.optional(),
  })
  .strict()
  .refine((v) => !v.startDate || !v.expectedEndDate || v.expectedEndDate >= v.startDate, {
    message: "Expected end date must not be before the start date",
    path: ["expectedEndDate"],
  });

export const updateProjectBody = z
  .object({
    title: localizedText(3, 200),
    description: localizedText(10, 10000, true),
    coverImage: imageRef.nullable(),
    category: z.enum(PROJECT_CATEGORIES),
    location: localizedText(2, 200),
    startDate: dateInput.nullable(),
    expectedEndDate: dateInput.nullable(),
    status: z.enum(PROJECT_STATUSES),
    targetAmount: z.number().int().min(0).max(10_000_000_000),
    beneficiaries: z.number().int().min(0).max(100_000_000).nullable(),
    objectives: localizedList(10, 300),
    progress: z.number().int().min(0).max(100),
    slug: slugSchema,
  })
  .partial()
  .strict()
  .refine(nonEmptyObject, "At least one field is required");

// Public `status` filters by operational status; admins filter publication state with `publishStatus`.
export const projectQueries = listQueries(
  ["newest", "oldest", "title"],
  { category: z.enum(PROJECT_CATEGORIES).optional(), status: z.enum(PROJECT_STATUSES).optional() },
  "publishStatus",
);
