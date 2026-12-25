import { Schema, model, type Types } from "mongoose";
import { localizedPath, type Localized } from "../../utils/localized";

export const PAYMENT_METHODS = ["BKASH", "NAGAD", "BANK_TRANSFER"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Ids the frontend uses for these methods. */
export const FRONTEND_METHOD_ID: Record<PaymentMethod, string> = { BKASH: "bkash", NAGAD: "nagad", BANK_TRANSFER: "bank" };

export interface ChannelDetail { label: Localized; value: string }

/**
 * Where donors are told to send money. High-risk data: a swapped number diverts donations.
 * Only VERIFIED channels are public; any edit un-verifies; a different admin must verify.
 */
export interface IPaymentChannel {
  method: PaymentMethod;
  details: ChannelDetail[];
  verified: boolean;
  verifiedAt?: Date | null;
  verifiedBy?: Types.ObjectId | null;
  createdBy: Types.ObjectId;
  /** Last person to change the details: cannot also be the verifier (two-person rule). */
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const detailSchema = new Schema<ChannelDetail>(
  { label: localizedPath(60), value: { type: String, required: true, trim: true, maxlength: 120 } },
  { _id: false },
);

const schema = new Schema<IPaymentChannel>(
  {
    method: { type: String, enum: [...PAYMENT_METHODS], required: true, unique: true, immutable: true },
    details: { type: [detailSchema], default: [], validate: [(v: unknown[]) => v.length <= 6, "At most 6 details"] },
    verified: { type: Boolean, default: false },
    verifiedAt: { type: Date },
    verifiedBy: { type: Schema.Types.ObjectId, ref: "User" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

export const PaymentChannel = model<IPaymentChannel>("PaymentChannel", schema);
