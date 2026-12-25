import { Schema, model, type MongooseQueryMiddleware, type Types } from "mongoose";

export const AUDIT_ACTIONS = [
  "LOGIN_SUCCESS", "LOGIN_DENIED", "LOGOUT", "PERMISSION_DENIED",
  "USER_CREATED", "USER_UPDATED", "USER_ACTIVATED", "USER_DEACTIVATED", "SESSIONS_REVOKED",
  "CONTENT_CREATED", "CONTENT_UPDATED", "CONTENT_DELETED", "CONTENT_STATUS_CHANGED",
  "CONTACT_MESSAGE_UPDATED", "CONTACT_MESSAGE_DELETED",
  "DONATION_CHECKOUT_CREATED", "DONATION_VERIFIED", "DONATION_FAILED", "DONATION_GATEWAY_MISMATCH", "DONATION_EXPORTED", "DONATIONS_EXPIRED",
  "PAYMENT_CHANNEL_CREATED", "PAYMENT_CHANNEL_UPDATED", "PAYMENT_CHANNEL_VERIFIED", "PAYMENT_CHANNEL_UNVERIFIED",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditMetadata = Record<string, string | number | boolean | null>;

export interface IAuditLog {
  action: AuditAction;
  actorId?: Types.ObjectId;
  actorEmail?: string;
  targetType?: string;
  targetId?: string;
  metadata?: AuditMetadata;
  ip?: string;
  userAgent?: string;
  requestId?: string;
  createdAt: Date;
}

const auditSchema = new Schema<IAuditLog>(
  {
    action: { type: String, enum: [...AUDIT_ACTIONS], required: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User" },
    actorEmail: { type: String, maxlength: 254 },
    targetType: { type: String, maxlength: 60 },
    targetId: { type: String, maxlength: 100 },
    metadata: { type: Schema.Types.Mixed },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 200 },
    requestId: { type: String, maxlength: 64 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

auditSchema.index({ createdAt: -1 });
auditSchema.index({ action: 1, createdAt: -1 });
auditSchema.index({ actorId: 1, createdAt: -1 });

// Append-only at the application level: updates and deletes through Mongoose are refused.
// This is a safeguard against mistakes, not a substitute for database permissions: in production,
// give the API's database user insert/find rights only on this collection.
const BLOCKED: MongooseQueryMiddleware[] = [
  "updateOne", "updateMany", "findOneAndUpdate", "findOneAndReplace", "replaceOne",
  "deleteOne", "deleteMany", "findOneAndDelete",
];
auditSchema.pre(BLOCKED, function () {
  throw new Error("Audit logs are immutable");
});
auditSchema.pre("save", function (next) {
  if (!this.isNew) return next(new Error("Audit logs are immutable"));
  next();
});

export const AuditLog = model<IAuditLog>("AuditLog", auditSchema);
