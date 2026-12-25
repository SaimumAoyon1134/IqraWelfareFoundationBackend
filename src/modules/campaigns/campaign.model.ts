import { Schema, model, type Types } from "mongoose";
import { slugField, workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedPath, type Localized } from "../../utils/localized";
import { imageRefSchema, type ImageRef } from "../../utils/media";

export interface ICampaign extends ContentBase {
  slug: string;
  title: Localized;
  description: Localized;
  /** Goal in whole BDT */
  targetAmount: number;
  /** SERVER-MANAGED: incremented only when a donation is verified by the gateway (same transaction). Never accepted from clients. */
  collectedAmount: number;
  /** Number of verified donations (server-managed) */
  donationCount: number;
  startDate: Date;
  endDate?: Date | null;
  projectId?: Types.ObjectId | null;
  coverImage?: ImageRef | null;
  status: ContentStatus;
}

const schema = new Schema<ICampaign>(
  {
    ...slugField,
    title: localizedPath(200),
    description: localizedPath(10000),
    targetAmount: { type: Number, required: true, min: 1, validate: Number.isInteger },
    collectedAmount: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    donationCount: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    startDate: { type: Date, required: true },
    endDate: { type: Date },
    projectId: { type: Schema.Types.ObjectId, ref: "Project" },
    coverImage: { type: imageRefSchema },
    ...workflowFields(),
  },
  { timestamps: true, versionKey: false },
);
schema.pre("validate", function (next) {
  if (this.startDate && this.endDate && this.endDate < this.startDate) this.invalidate("endDate", "End date must not be before the start date");
  next();
});
schema.index({ status: 1, startDate: -1 });

export const Campaign = model<ICampaign>("Campaign", schema);
