import { Schema, model } from "mongoose";
import { workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedPath, type Localized } from "../../utils/localized";
import { imageRefSchema, type ImageRef } from "../../utils/media";

export const DESIGNATIONS = [
  "CHAIRMAN", "PRESIDENT", "VICE_PRESIDENT", "GENERAL_SECRETARY", "JOINT_SECRETARY", "TREASURER", "EXECUTIVE_MEMBER", "GENERAL_MEMBER", "HONOURABLE_MEMBER",
] as const;
export type Designation = (typeof DESIGNATIONS)[number];

/** Role keys the frontend uses. */
export const FRONTEND_ROLE: Record<Designation, string> = {
  CHAIRMAN: "chairman", PRESIDENT: "president", VICE_PRESIDENT: "vicePresident", GENERAL_SECRETARY: "generalSecretary",
  JOINT_SECRETARY: "jointSecretary", TREASURER: "treasurer", EXECUTIVE_MEMBER: "executiveMember", GENERAL_MEMBER: "generalMember", HONOURABLE_MEMBER: "honourableMember",
};

export interface SocialLinks { facebook?: string; linkedin?: string; x?: string; youtube?: string; instagram?: string }

export interface IMember extends ContentBase {
  name: Localized;
  designation: Designation;
  biography?: Localized;
  profileImage?: ImageRef | null;
  /** PRIVATE: never returned by public endpoints. */
  email?: string | null;
  /** PRIVATE: never returned by public endpoints. */
  phone?: string | null;
  socialLinks?: SocialLinks;
  displayOrder: number;
  status: ContentStatus;
}

const schema = new Schema<IMember>(
  {
    name: localizedPath(100),
    designation: { type: String, enum: [...DESIGNATIONS], required: true },
    biography: localizedPath(2000, false),
    profileImage: { type: imageRefSchema },
    email: { type: String, lowercase: true, trim: true, maxlength: 254 },
    phone: { type: String, trim: true, maxlength: 20 },
    socialLinks: {
      type: new Schema({ facebook: String, linkedin: String, x: String, youtube: String, instagram: String }, { _id: false }),
    },
    displayOrder: { type: Number, default: 100, min: 0, max: 10000 },
    ...workflowFields(),
  },
  { timestamps: true, versionKey: false },
);
schema.index({ status: 1, designation: 1, displayOrder: 1 });

export const Member = model<IMember>("Member", schema);
