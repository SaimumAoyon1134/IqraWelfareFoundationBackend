import type { Types } from "mongoose";
import { MediaAsset } from "../../src/modules/media/media.model";
import { imageUrl, rawUrl } from "../../src/utils/mediaUrls";

/** Creates an upload record as if the user had uploaded the file, and returns the reference to put in content. */
export async function seedImage(userId: Types.ObjectId | string, publicId: string) {
  const url = imageUrl("demo-cloud", publicId);
  await MediaAsset.create({ publicId, kind: "image", state: "READY", url, format: "jpg", bytes: 1000, width: 1200, height: 800, uploadedBy: userId });
  return { url, publicId, width: 1200, height: 800 };
}

export async function seedPdf(userId: Types.ObjectId | string, publicId: string) {
  const url = rawUrl("demo-cloud", publicId);
  await MediaAsset.create({ publicId, kind: "raw", state: "READY", url, format: "pdf", bytes: 1000, uploadedBy: userId });
  return { url, publicId };
}
