import type { UploadApiResponse } from "cloudinary";
import { getCloudinary } from "../config/cloudinary";
import { env } from "../config/env";
import { ALLOWED_VIDEO_FORMATS } from "../constants/media";
import { AppError } from "../utils/AppError";
import { logger } from "../utils/logger";

export type StorageKind = "image" | "video" | "raw";

export interface StoredAsset {
  publicId: string;
  format: string;
  bytes: number;
  width?: number | undefined;
  height?: number | undefined;
  duration?: number | undefined;
}

/** Everything the app needs from the media host, behind an interface so tests can replace it. */
export interface MediaStorage {
  uploadBuffer(buffer: Buffer, opts: { kind: "image" | "raw"; publicId: string }): Promise<StoredAsset>;
  /** Looks up an asset (used to verify direct video uploads). Null when it does not exist. */
  getResource(publicId: string, kind: StorageKind): Promise<StoredAsset | null>;
  destroy(publicId: string, kind: StorageKind): Promise<void>;
  /** Signed parameters for a direct browser-to-Cloudinary video upload. */
  signVideoUpload(publicId: string): { uploadUrl: string; fields: Record<string, string | number> };
}

const unavailable = (err: unknown, action: string): never => {
  logger.error({ err, action }, "Cloudinary error");
  throw new AppError(502, "Media storage is temporarily unavailable");
};

const toAsset = (r: { public_id: string; format?: string; bytes: number; width?: number; height?: number; duration?: number }): StoredAsset => ({
  publicId: r.public_id, format: r.format ?? "", bytes: r.bytes, width: r.width, height: r.height, duration: r.duration,
});

export const mediaStorage: MediaStorage = {
  async uploadBuffer(buffer, { kind, publicId }) {
    const cloud = getCloudinary();
    try {
      const res = await new Promise<UploadApiResponse>((resolve, reject) => {
        const stream = cloud.uploader.upload_stream(
          {
            resource_type: kind,
            public_id: publicId, // chosen by the server, never derived from the client's filename
            overwrite: false,
            unique_filename: false,
            use_filename: false,
            ...(kind === "image" && { allowed_formats: ["jpg", "png", "webp"] }), // Cloudinary re-checks the real format
          },
          (err, result) => (err || !result ? reject(err ?? new Error("Empty upload result")) : resolve(result)),
        );
        stream.end(buffer);
      });
      return toAsset(res);
    } catch (err) {
      return unavailable(err, "upload");
    }
  },

  async getResource(publicId, kind) {
    const cloud = getCloudinary();
    try {
      return toAsset(await cloud.api.resource(publicId, { resource_type: kind }));
    } catch (err) {
      if ((err as { http_code?: number }).http_code === 404) return null;
      return unavailable(err, "getResource");
    }
  },

  async destroy(publicId, kind) {
    const cloud = getCloudinary();
    try {
      await cloud.uploader.destroy(publicId, { resource_type: kind, invalidate: true });
    } catch (err) {
      unavailable(err, "destroy");
    }
  },

  signVideoUpload(publicId) {
    const cloud = getCloudinary();
    const params = { allowed_formats: ALLOWED_VIDEO_FORMATS.join(","), public_id: publicId, timestamp: Math.floor(Date.now() / 1000) };
    const signature = cloud.utils.api_sign_request(params, env.CLOUDINARY_API_SECRET as string);
    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/video/upload`,
      fields: { ...params, api_key: env.CLOUDINARY_API_KEY as string, signature },
    };
  },
};
