import { z } from "zod";
import { CONTACT_STATUSES } from "./contact.model";
import { paginationShape } from "../../utils/pagination";
import { emailSchema, plainText } from "../../utils/validators";

/** `website` is a honeypot: invisible to people, filled in by bots. */
export const contactBody = z
  .object({
    name: plainText(2, 100),
    email: emailSchema,
    phone: z.string().trim().regex(/^\+?[0-9\s-]{7,16}$/, "Invalid phone number").optional(),
    subject: plainText(2, 150),
    message: plainText(10, 2000, true),
    website: z.string().max(200).optional(),
  })
  .strict();

export const updateContactStatusBody = z.object({ status: z.enum(CONTACT_STATUSES) }).strict();

export const listContactQuery = z
  .object({ ...paginationShape, status: z.enum(CONTACT_STATUSES).optional(), search: z.string().trim().max(100).optional() })
  .strict();

export type ContactBody = z.infer<typeof contactBody>;
export type ListContactQuery = z.infer<typeof listContactQuery>;
