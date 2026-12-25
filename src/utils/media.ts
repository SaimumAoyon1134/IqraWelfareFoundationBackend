import { Schema } from "mongoose";
import { z } from "zod";
import { env } from "../config/env";

export interface ImageRef { url: string; publicId: string; width?: number | undefined; height?: number | undefined }
export interface FileRef { url: string; publicId: string; bytes?: number | undefined }

const CLOUDINARY_HOST = "res.cloudinary.com";
const PUBLIC_ID = /^[\w\-/.]{1,200}$/;

/**
 * Media may only point at the foundation's own Cloudinary storage over https, and the URL must actually contain
 * the stated publicId. This blocks tracking pixels, hot-linked third-party images and javascript:/data: URLs.
 */
export function isAllowedMediaUrl(rawUrl: string, publicId: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" || u.hostname !== CLOUDINARY_HOST) return false;
    if (env.CLOUDINARY_CLOUD_NAME && !u.pathname.startsWith(`/${env.CLOUDINARY_CLOUD_NAME}/`)) return false;
    return decodeURIComponent(u.pathname).includes(publicId);
  } catch {
    return false;
  }
}

const mediaShape = {
  url: z.string().max(500),
  publicId: z.string().regex(PUBLIC_ID, "Invalid media id"),
};
const mediaCheck = (v: { url: string; publicId: string }) => isAllowedMediaUrl(v.url, v.publicId);
const MEDIA_MESSAGE = "Media must be stored in the foundation's Cloudinary account";

export const imageRef = z
  .object({ ...mediaShape, width: z.number().int().positive().max(20000).optional(), height: z.number().int().positive().max(20000).optional() })
  .refine(mediaCheck, MEDIA_MESSAGE); // extra keys (e.g. the upload "id") are dropped, not stored

export const fileRef = z
  .object({ ...mediaShape, bytes: z.number().int().positive().max(20_000_000).optional() })
  .refine(mediaCheck, MEDIA_MESSAGE);

export const imageRefSchema = new Schema<ImageRef>(
  { url: { type: String, required: true, maxlength: 500 }, publicId: { type: String, required: true, maxlength: 200 }, width: Number, height: Number },
  { _id: false },
);
export const fileRefSchema = new Schema<FileRef>(
  { url: { type: String, required: true, maxlength: 500 }, publicId: { type: String, required: true, maxlength: 200 }, bytes: Number },
  { _id: false },
);
