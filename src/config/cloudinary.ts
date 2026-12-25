import { v2 as cloudinary } from "cloudinary";
import { env } from "./env";
import { AppError } from "../utils/AppError";

let configured = false;

/** Lazily configures the SDK. Without credentials, media endpoints answer 503 instead of crashing the whole API. */
export function getCloudinary(): typeof cloudinary {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw new AppError(503, "Media storage is not configured");
  }
  if (!configured) {
    cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET, secure: true });
    configured = true;
  }
  return cloudinary;
}
