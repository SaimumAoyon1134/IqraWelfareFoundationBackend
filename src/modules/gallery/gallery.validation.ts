import { z } from "zod";
import { GALLERY_CATEGORIES } from "./gallery.model";
import { listQueries } from "../content/content.validation";
import { localizedText } from "../../utils/localized";
import { nonEmptyObject, objectIdSchema, plainText } from "../../utils/validators";

/** Text fields that travel with the image files in the multipart request. Flat names because multipart has no nesting. */
export const galleryUploadBody = z
  .object({
    titleEn: plainText(3, 200),
    titleBn: plainText(0, 200).optional(),
    descriptionEn: plainText(0, 1000, true).optional(),
    descriptionBn: plainText(0, 1000, true).optional(),
    category: z.enum(GALLERY_CATEGORIES),
    event: objectIdSchema.optional(),
  })
  .strict();

export const updateGalleryBody = z
  .object({
    title: localizedText(3, 200),
    description: localizedText(1, 1000, true),
    category: z.enum(GALLERY_CATEGORIES),
    event: objectIdSchema.nullable(),
  })
  .partial()
  .strict()
  .refine(nonEmptyObject, "At least one field is required");

// Creation goes through the multipart upload route, so this schema is only a placeholder for the engine.
export const createGalleryBody = z.never();

export const galleryQueries = listQueries(["newest", "oldest", "title"], { category: z.enum(GALLERY_CATEGORIES).optional(), event: objectIdSchema.optional() });

export type GalleryUploadBody = z.infer<typeof galleryUploadBody>;
