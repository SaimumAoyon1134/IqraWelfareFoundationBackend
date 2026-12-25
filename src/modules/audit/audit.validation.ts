import { z } from "zod";
import { AUDIT_ACTIONS } from "./audit.model";
import { paginationShape } from "../../utils/pagination";
import { objectIdSchema } from "../../utils/validators";

export const listAuditQuery = z
  .object({
    ...paginationShape,
    action: z.enum(AUDIT_ACTIONS).optional(),
    actorId: objectIdSchema.optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .strict();

export type ListAuditQuery = z.infer<typeof listAuditQuery>;
