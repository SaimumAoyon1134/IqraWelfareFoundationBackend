import { Schema, model, type Types } from "mongoose";
import { touchesProtectedFields } from "./donation.guard";

export const PAYMENT_STATUSES = ["PENDING", "VERIFIED", "FAILED", "REFUNDED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
/** Only SSLCOMMERZ is used today (it carries bKash, Nagad, cards and banking). The rest are reserved. */
export const PAYMENT_METHODS = ["BKASH", "NAGAD", "BANK_TRANSFER", "SSLCOMMERZ", "OTHER"] as const;
export type DonationMethod = (typeof PAYMENT_METHODS)[number];

export interface IDonation {
  /** Our own unique reference, also the gateway's tran_id */
  transactionId: string;
  donorName: string;
  donorEmail: string;
  donorPhone?: string;
  /** Whole BDT */
  amount: number;
  currency: "BDT";
  paymentMethod: DonationMethod;
  /** Becomes VERIFIED only when the payment gateway confirms the payment to this server. */
  paymentStatus: PaymentStatus;
  failureReason?: string;
  projectId?: Types.ObjectId;
  campaignId?: Types.ObjectId;
  /** The bank/wallet transaction id reported by the gateway */
  transactionReference?: string;
  paymentGateway: "SSLCOMMERZ";
  /** e.g. "BKASH-BKash", "VISA-Dutch Bangla" */
  gatewayChannel?: string;
  gatewayValId?: string;
  gatewayPageUrl?: string;
  verifiedAt?: Date;
  /** The donor agreed to appear (anonymously: amount and date only) in the public history. */
  showInPublicHistory: boolean;
  idempotencyKey?: string;
  requestFingerprint?: string;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<IDonation>(
  {
    transactionId: { type: String, required: true, unique: true, immutable: true },
    donorName: { type: String, required: true, trim: true, maxlength: 100, immutable: true },
    donorEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254, immutable: true },
    donorPhone: { type: String, trim: true, maxlength: 20, immutable: true },
    amount: { type: Number, required: true, min: 1, validate: Number.isInteger, immutable: true },
    currency: { type: String, enum: ["BDT"], default: "BDT", immutable: true },
    paymentMethod: { type: String, enum: [...PAYMENT_METHODS], default: "SSLCOMMERZ", immutable: true },
    paymentStatus: { type: String, enum: [...PAYMENT_STATUSES], default: "PENDING", required: true },
    failureReason: { type: String, maxlength: 60 },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", immutable: true },
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", immutable: true },
    transactionReference: { type: String, maxlength: 100 },
    paymentGateway: { type: String, enum: ["SSLCOMMERZ"], default: "SSLCOMMERZ", immutable: true },
    gatewayChannel: { type: String, maxlength: 100 },
    gatewayValId: { type: String, maxlength: 100 },
    gatewayPageUrl: { type: String, maxlength: 500 },
    verifiedAt: { type: Date },
    showInPublicHistory: { type: Boolean, default: false },
    idempotencyKey: { type: String, maxlength: 64, immutable: true },
    requestFingerprint: { type: String, maxlength: 64, immutable: true },
  },
  { timestamps: true, versionKey: false },
);

schema.index({ gatewayValId: 1 }, { unique: true, sparse: true }); // one gateway payment can verify only one donation
schema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
schema.index({ paymentStatus: 1, createdAt: -1 });
schema.index({ campaignId: 1, paymentStatus: 1 });
schema.index({ projectId: 1, paymentStatus: 1 });
schema.index({ showInPublicHistory: 1, paymentStatus: 1, verifiedAt: -1 });

// ---- Financial records are append-only. Defence in depth: the service never does these, and the model refuses them. ----
const refuseChange = () => {
  throw new Error("Donation amounts, donors and references cannot be changed");
};
schema.pre(["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"], function () {
  if (touchesProtectedFields((this as unknown as { getUpdate(): unknown }).getUpdate())) refuseChange();
});
schema.pre(["deleteOne", "deleteMany", "findOneAndDelete"], function () {
  throw new Error("Donation records cannot be deleted");
});
schema.pre("deleteOne", { document: true, query: false }, function () {
  throw new Error("Donation records cannot be deleted");
});

export const Donation = model<IDonation>("Donation", schema);
