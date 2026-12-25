import { Schema, model, type Types } from "mongoose";

export const MEDIA_KINDS = ["image", "video", "raw"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/**
 * Registry of every file this API put (or authorised) in Cloudinary.
 *  - PENDING: a signed video upload slot was issued, the file is not verified yet
 *  - READY:   verified; may be attached to ONE content item
 * An asset belongs to at most one owner (`attachedTo`), so nothing is shared by accident,
 * and when the owner is deleted or the file replaced, the asset is deleted from Cloudinary too.
 */
export interface IMediaAsset {
  publicId: string;
  kind: MediaKind;
  state: "PENDING" | "READY";
  url?: string;
  format?: string;
  bytes?: number;
  width?: number;
  height?: number;
  duration?: number;
  uploadedBy: Types.ObjectId;
  attachedTo?: { resource: string; id: string } | null;
  createdAt: Date;
}

const schema = new Schema<IMediaAsset>(
  {
    publicId: { type: String, required: true, unique: true, immutable: true, maxlength: 200 },
    kind: { type: String, enum: [...MEDIA_KINDS], required: true, immutable: true },
    state: { type: String, enum: ["PENDING", "READY"], required: true },
    url: { type: String, maxlength: 500 },
    format: { type: String, maxlength: 10 },
    bytes: Number,
    width: Number,
    height: Number,
    duration: Number,
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    attachedTo: { type: new Schema({ resource: String, id: String }, { _id: false }), default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
schema.index({ attachedTo: 1, createdAt: 1 });
schema.index({ uploadedBy: 1, state: 1 });

export const MediaAsset = model<IMediaAsset>("MediaAsset", schema);
