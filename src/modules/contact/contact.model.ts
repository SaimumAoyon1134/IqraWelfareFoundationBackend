import { Schema, model, type Types } from "mongoose";

export const CONTACT_STATUSES = ["NEW", "READ", "HANDLED", "SPAM"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export interface IContactMessage {
  name: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
  status: ContactStatus;
  /** Kept for abuse handling. Decide a retention period and purge old messages. */
  ip?: string;
  userAgent?: string;
  handledBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<IContactMessage>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    phone: { type: String, trim: true, maxlength: 20 },
    subject: { type: String, required: true, trim: true, maxlength: 150 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    status: { type: String, enum: [...CONTACT_STATUSES], default: "NEW", required: true },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 200 },
    handledBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ status: 1, createdAt: -1 });

export const ContactMessage = model<IContactMessage>("ContactMessage", schema);
