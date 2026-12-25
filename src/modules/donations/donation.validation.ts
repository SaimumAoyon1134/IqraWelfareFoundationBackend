import { z } from "zod";
import { MAX_DONATION, MIN_DONATION } from "../../constants/donation";
import { paginationShape } from "../../utils/pagination";
import { dateInput, emailSchema, objectIdSchema, plainText } from "../../utils/validators";
import { PAYMENT_STATUSES } from "./donation.model";

export const checkoutBody = z
  .object({
    amount: z.number().int("Amount must be a whole number of taka").min(MIN_DONATION).max(MAX_DONATION),
    campaignId: objectIdSchema.optional(),
    projectId: objectIdSchema.optional(),
    donorName: plainText(2, 100),
    donorEmail: emailSchema,
    donorPhone: z.string().trim().regex(/^\+?[0-9\s-]{7,16}$/, "Invalid phone number"),
    /** Agree to appear in the public history, anonymously (amount and date only). Default: no. */
    showInPublicHistory: z.boolean().optional(),
  })
  .strict();

export const transactionParams = z.object({ transactionId: z.string().regex(/^IQ[a-f0-9]{20}$/, "Invalid reference") }).strict();

/** The gateway posts many fields; we read only these two, as plain strings. */
export const callbackBody = z.object({ tran_id: z.string().min(1).max(64), val_id: z.string().min(1).max(64).optional() }).passthrough();

export const listDonationsQuery = z
  .object({
    ...paginationShape,
    status: z.enum(PAYMENT_STATUSES).optional(),
    campaignId: objectIdSchema.optional(),
    projectId: objectIdSchema.optional(),
    from: dateInput.optional(),
    to: dateInput.optional(),
    search: z.string().trim().max(100).optional(),
    sort: z.enum(["newest", "oldest", "amount"]).optional(),
  })
  .strict();

export const historyQuery = z.object({ ...paginationShape, campaignId: objectIdSchema.optional() }).strict();
export const reportQuery = z.object({ from: dateInput.optional(), to: dateInput.optional(), groupBy: z.enum(["day", "month"]).default("month") }).strict();
export const exportQuery = z.object({ from: dateInput.optional(), to: dateInput.optional() }).strict();

export type CheckoutBody = z.infer<typeof checkoutBody>;
export type CallbackBody = { tran_id: string; val_id?: string | undefined };
export type ListDonationsQuery = z.infer<typeof listDonationsQuery>;
export type HistoryQuery = z.infer<typeof historyQuery>;
export type ReportQuery = z.infer<typeof reportQuery>;
export type ExportQuery = z.infer<typeof exportQuery>;
