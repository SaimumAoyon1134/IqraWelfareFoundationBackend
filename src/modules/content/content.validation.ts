import { z } from "zod";
import { CONTENT_STATUSES } from "./content.types";
import { paginationShape } from "../../utils/pagination";
import { objectIdSchema } from "../../utils/validators";
import { RESERVED_SLUGS, SLUG_PATTERN } from "../../utils/slugify";

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(120)
  .regex(SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens")
  .refine((v) => !RESERVED_SLUGS.has(v), "This slug is reserved");

export const idParams = z.object({ id: objectIdSchema }).strict();
export const slugParams = z.object({ key: slugSchema }).strict();
export const idKeyParams = z.object({ key: objectIdSchema }).strict();

/**
 * Builds the public and admin list-query schemas for a module.
 * `sorts` are named presets (never raw field names from the client); `extra` adds module filters.
 */
export function listQueries(sorts: [string, ...string[]], extra: z.ZodRawShape = {}, statusParam = "status") {
  const base = { ...paginationShape, search: z.string().trim().max(100).optional(), sort: z.enum([...sorts, "updated"] as [string, ...string[]]).optional(), ...extra };
  return {
    publicQuery: z.object(base).strict(),
    manageQuery: z.object({ ...base, [statusParam]: z.enum(CONTENT_STATUSES).optional() }).strict(),
  };
}

export const tagsSchema = z.array(z.string().trim().toLowerCase().min(1).max(30).regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} -]*$/u, "Invalid tag")).max(10);
