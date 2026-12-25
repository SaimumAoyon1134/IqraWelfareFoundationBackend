import { z } from "zod";
import { ROLES } from "../../constants/permissions";
import { paginationShape } from "../../utils/pagination";
import { emailSchema, objectIdSchema } from "../../utils/validators";

const roleSchema = z.enum(ROLES);
const nameSchema = z.string().trim().min(2).max(100);

export const createUserBody = z.object({ email: emailSchema, name: nameSchema, role: roleSchema }).strict();

export const updateUserBody = z
  .object({ name: nameSchema.optional(), role: roleSchema.optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "At least one field is required");

export const listUsersQuery = z
  .object({
    ...paginationShape,
    search: z.string().trim().max(100).optional(),
    role: roleSchema.optional(),
    isActive: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  })
  .strict();

export const idParams = z.object({ id: objectIdSchema }).strict();

export type CreateUserBody = z.infer<typeof createUserBody>;
export type UpdateUserBody = z.infer<typeof updateUserBody>;
export type ListUsersQuery = z.infer<typeof listUsersQuery>;
