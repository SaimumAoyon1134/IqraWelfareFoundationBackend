import { Schema, model, type Types } from "mongoose";
import { workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedPath, type Localized } from "../../utils/localized";
import { imageRefSchema, type ImageRef } from "../../utils/media";

export const GALLERY_CATEGORIES = ["RELIEF", "EDUCATION", "COMMUNITY", "EVENTS"] as const;
export type GalleryCategory = (typeof GALLERY_CATEGORIES)[number];

export interface IGalleryItem extends ContentBase {
  title: Localized;
  description?: Localized;
  image: ImageRef;
  category: GalleryCategory;
  event?: Types.ObjectId | null;
  status: ContentStatus;
}

const schema = new Schema<IGalleryItem>(
  {
    title: localizedPath(200),
    description: localizedPath(1000, false),
    image: { type: imageRefSchema, required: true },
    category: { type: String, enum: [...GALLERY_CATEGORIES], required: true },
    event: { type: Schema.Types.ObjectId, ref: "Event" },
    ...workflowFields(),
  },
  { timestamps: true, versionKey: false },
);
schema.index({ status: 1, category: 1, publishedAt: -1 });
schema.index({ event: 1 });

export const GalleryItem = model<IGalleryItem>("GalleryItem", schema);
