import { Schema, model, type Types } from "mongoose";
import { ROLES, type Role } from "../../constants/permissions";

export interface IUser {
  /** Firebase account that proves this administrator's identity */
  firebaseUid: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  lastLoginAt?: Date;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    firebaseUid: { type: String, required: true, unique: true, immutable: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    role: { type: String, enum: [...ROLES], required: true },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", immutable: true },
  },
  { timestamps: true, versionKey: false },
);

userSchema.index({ role: 1, isActive: 1 });

export const User = model<IUser>("User", userSchema);
