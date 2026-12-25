import { Schema, model } from "mongoose";
import { workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedPath, type Localized } from "../../utils/localized";
import { fileRefSchema, type FileRef } from "../../utils/media";

export const NOTICE_CATEGORIES = ["OFFICIAL", "EVENT", "RECRUITMENT", "VOLUNTEER", "CAMPAIGN", "IMPORTANT"] as const;
export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number];

/** `publishedAt` (set on publication) is the notice's publish date. */
export interface INotice extends ContentBase {
  title: Localized;
  description: Localized;
  category: NoticeCategory;
  attachment?: FileRef | null;
  /** After this moment the notice disappears from the public site. */
  expiryDate?: Date | null;
  /** Application / response deadline shown on the notice. */
  deadline?: Date | null;
  pinned: boolean;
  status: ContentStatus;
}

const schema = new Schema<INotice>(
  {
    title: localizedPath(200),
    description: localizedPath(5000),
    category: { type: String, enum: [...NOTICE_CATEGORIES], required: true },
    attachment: { type: fileRefSchema },
    expiryDate: { type: Date },
    deadline: { type: Date },
    pinned: { type: Boolean, default: false },
    ...workflowFields(),
  },
  { timestamps: true, versionKey: false },
);
schema.index({ status: 1, pinned: -1, publishedAt: -1 });
schema.index({ status: 1, expiryDate: 1 });

export const Notice = model<INotice>("Notice", schema);
