import { Schema, model } from "mongoose";
import { slugField, workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedPath, type Localized } from "../../utils/localized";
import { imageRefSchema, type ImageRef } from "../../utils/media";

export const NEWS_CATEGORIES = ["NEWS", "ANNOUNCEMENT"] as const;
export type NewsCategory = (typeof NEWS_CATEGORIES)[number];

export interface INews extends ContentBase {
  slug: string;
  title: Localized;
  excerpt: Localized;
  content: Localized;
  featuredImage?: ImageRef | null;
  category: NewsCategory;
  /** Display name shown with the article (defaults to the creator's name) */
  author: string;
  status: ContentStatus;
  tags: string[];
}

const schema = new Schema<INews>(
  {
    ...slugField,
    title: localizedPath(200),
    excerpt: localizedPath(300),
    content: localizedPath(20000),
    featuredImage: { type: imageRefSchema },
    category: { type: String, enum: [...NEWS_CATEGORIES], default: "NEWS", required: true },
    author: { type: String, required: true, trim: true, maxlength: 100 },
    tags: { type: [String], default: [] },
    ...workflowFields(),
  },
  { timestamps: true, versionKey: false },
);
schema.index({ status: 1, publishedAt: -1 });
schema.index({ category: 1, status: 1, publishedAt: -1 });

export const News = model<INews>("News", schema);
