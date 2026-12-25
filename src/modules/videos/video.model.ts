import { Schema, model } from "mongoose";
import { workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedPath, type Localized } from "../../utils/localized";

export const VIDEO_TYPES = ["YOUTUBE", "CLOUDINARY"] as const;
export type VideoType = (typeof VIDEO_TYPES)[number];
export const VIDEO_CATEGORIES = ["DOCUMENTARY", "ACTIVITY", "EVENT"] as const;
export type VideoCategory = (typeof VIDEO_CATEGORIES)[number];

/** Only an 11-character YouTube id or a verified Cloudinary asset is stored: never pasted HTML or arbitrary URLs. */
export interface IVideo extends ContentBase {
  title: Localized;
  description?: Localized;
  videoType: VideoType;
  youtubeId?: string;
  cloudinaryPublicId?: string;
  /** Derived by the server. */
  videoUrl: string;
  /** Derived by the server. */
  thumbnail: string;
  bytes?: number;
  duration?: number;
  category: VideoCategory;
  status: ContentStatus;
}

const schema = new Schema<IVideo>(
  {
    title: localizedPath(200),
    description: localizedPath(1000, false),
    videoType: { type: String, enum: [...VIDEO_TYPES], required: true, immutable: true },
    youtubeId: { type: String, match: /^[A-Za-z0-9_-]{11}$/, immutable: true },
    cloudinaryPublicId: { type: String, immutable: true },
    videoUrl: { type: String, required: true, maxlength: 500 },
    thumbnail: { type: String, required: true, maxlength: 500 },
    bytes: Number,
    duration: Number,
    category: { type: String, enum: [...VIDEO_CATEGORIES], required: true },
    ...workflowFields(),
  },
  { timestamps: true, versionKey: false },
);
schema.index({ status: 1, category: 1, publishedAt: -1 });

export const Video = model<IVideo>("Video", schema);
