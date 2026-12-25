import mongoose, { type HydratedDocument } from "mongoose";
import { randomBytes } from "node:crypto";
import { env } from "../../config/env";
import {
  ALLOWED_VIDEO_FORMATS, MAX_DOCUMENT_BYTES, MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS, MAX_VIDEO_BYTES, PENDING_VIDEO_LIMIT,
} from "../../constants/media";
import { mediaStorage } from "../../services/cloudinary.service";
import { AppError } from "../../utils/AppError";
import { sniffFileType, type SniffedFile } from "../../utils/fileType";
import { logger } from "../../utils/logger";
import { imageUrl, rawUrl, videoThumbnailUrl, videoUrl } from "../../utils/mediaUrls";
import type { AuthUser } from "../auth/auth.types";
import { MediaAsset, type IMediaAsset, type MediaKind } from "./media.model";
import type { MediaRef } from "./media.refs";

type Asset = HydratedDocument<IMediaAsset>;
export interface IncomingFile { buffer: Buffer; mimetype: string; size: number }
export interface InspectedFile { buffer: Buffer; sniffed: SniffedFile }

const randomId = () => randomBytes(16).toString("hex");

export function cloudName(): string {
  if (!env.CLOUDINARY_CLOUD_NAME) throw new AppError(503, "Media storage is not configured");
  return env.CLOUDINARY_CLOUD_NAME;
}

const unavailable = () => new AppError(422, "A media file is missing, already in use, or not yours", [{ field: "media", message: "Upload the file again" }]);

/**
 * Checks a file by its CONTENT. The filename is ignored entirely, and the declared type must agree with
 * what the bytes really are. Throws 415 for anything that is not a JPEG, PNG, WebP or PDF.
 */
export function inspectFile(file: IncomingFile, expect: "image" | "document"): InspectedFile {
  const sniffed = sniffFileType(file.buffer);
  if (!sniffed || sniffed.kind !== expect || sniffed.mime !== file.mimetype) {
    throw new AppError(415, expect === "image" ? "Only JPEG, PNG or WebP images are accepted" : "Only PDF documents are accepted");
  }
  const limit = expect === "image" ? MAX_IMAGE_BYTES : MAX_DOCUMENT_BYTES;
  if (file.buffer.length > limit) throw new AppError(413, "File too large");
  return { buffer: file.buffer, sniffed };
}

export interface UploadedImage { id: string; url: string; publicId: string; width: number; height: number }
export interface UploadedDocument { id: string; url: string; publicId: string; bytes: number }

export async function uploadImage(file: InspectedFile, actor: AuthUser): Promise<UploadedImage> {
  const publicId = `iqra/images/${randomId()}`;
  const stored = await mediaStorage.uploadBuffer(file.buffer, { kind: "image", publicId });
  const width = stored.width ?? 0;
  const height = stored.height ?? 0;
  if (width * height > MAX_IMAGE_PIXELS) {
    await mediaStorage.destroy(stored.publicId, "image").catch((err) => logger.error({ err }, "Failed to remove oversize image"));
    throw new AppError(422, "Image dimensions are too large");
  }
  const url = imageUrl(cloudName(), stored.publicId);
  const asset = await MediaAsset.create({
    publicId: stored.publicId, kind: "image", state: "READY", url, format: stored.format, bytes: stored.bytes, width, height, uploadedBy: actor.id,
  });
  return { id: String(asset._id), url, publicId: stored.publicId, width, height };
}

export async function uploadDocument(file: InspectedFile, actor: AuthUser): Promise<UploadedDocument> {
  const publicId = `iqra/documents/${randomId()}.pdf`; // raw files keep their extension in the public id
  const stored = await mediaStorage.uploadBuffer(file.buffer, { kind: "raw", publicId });
  const url = rawUrl(cloudName(), stored.publicId);
  const asset = await MediaAsset.create({ publicId: stored.publicId, kind: "raw", state: "READY", url, format: "pdf", bytes: stored.bytes, uploadedBy: actor.id });
  return { id: String(asset._id), url, publicId: stored.publicId, bytes: stored.bytes };
}

// ---------------------------------------------------------------- attaching media to content
/**
 * Every media reference in content must be a READY asset that THIS person uploaded and nobody uses yet,
 * and the URL must be exactly the one issued for it (a client cannot point at a different path).
 * Anything else (unknown id, someone else's upload, already attached, wrong type) answers the same generic 422.
 */
export async function assertAttachable(refs: MediaRef[], actor: AuthUser): Promise<void> {
  for (const ref of refs) {
    const asset = await MediaAsset.findOne({ publicId: ref.publicId });
    const ok =
      asset && asset.kind === ref.kind && asset.state === "READY" && !asset.attachedTo && String(asset.uploadedBy) === actor.id && (!ref.url || ref.url === asset.url);
    if (!ok) throw unavailable();
  }
}

/** Atomically claims assets for an owner. If any claim fails, the ones already taken are released again. */
export async function attach(refs: MediaRef[], owner: { resource: string; id: string }): Promise<void> {
  const claimed: string[] = [];
  for (const ref of refs) {
    const won = await MediaAsset.findOneAndUpdate({ publicId: ref.publicId, state: "READY", attachedTo: null }, { $set: { attachedTo: owner } });
    if (!won) {
      await detach(claimed.map((publicId) => ({ publicId, kind: "image" as MediaKind })));
      throw unavailable();
    }
    claimed.push(ref.publicId);
  }
}

export async function detach(refs: MediaRef[]): Promise<void> {
  if (refs.length === 0) return;
  await MediaAsset.updateMany({ publicId: mongoose.trusted({ $in: refs.map((r) => r.publicId) }) }, { $set: { attachedTo: null } });
}

/** Deletes assets from Cloudinary and from the registry (content deleted, or the file replaced). Best effort: failures are logged and the nightly cleanup retries. */
export async function release(refs: MediaRef[]): Promise<void> {
  for (const ref of refs) {
    try {
      await mediaStorage.destroy(ref.publicId, ref.kind);
      await MediaAsset.deleteOne({ publicId: ref.publicId });
    } catch (err) {
      logger.error({ err, publicId: ref.publicId }, "Could not delete media; it stays detached for the cleanup job");
      await MediaAsset.updateOne({ publicId: ref.publicId }, { $set: { attachedTo: null } });
    }
  }
}

/** Throws the uploaded-but-never-used assets away (e.g. after a failed multi-upload). */
export async function discardUnattached(publicIds: string[]): Promise<void> {
  const assets = await MediaAsset.find({ publicId: mongoose.trusted({ $in: publicIds }), attachedTo: null });
  await release(assets.map((a) => ({ publicId: a.publicId, kind: a.kind })));
}

/** An uploader (or a SUPER_ADMIN) may remove an upload that is not used anywhere yet. */
export async function deleteUnattachedUpload(id: string, actor: AuthUser): Promise<void> {
  const asset = await MediaAsset.findById(id);
  if (!asset) throw AppError.notFound("Upload not found");
  if (String(asset.uploadedBy) !== actor.id && actor.role !== "SUPER_ADMIN") throw AppError.forbidden();
  if (asset.attachedTo) throw AppError.conflict("This file is in use. Remove it from its content first");
  await release([{ publicId: asset.publicId, kind: asset.kind }]);
}

// ---------------------------------------------------------------- direct (signed) video uploads
export async function signVideoUpload(actor: AuthUser) {
  const pending = await MediaAsset.countDocuments({ uploadedBy: actor.id, state: "PENDING" });
  if (pending >= PENDING_VIDEO_LIMIT) throw new AppError(429, "Too many unfinished video uploads. Finish or wait for them to expire");
  const publicId = `iqra/videos/${randomId()}`;
  await MediaAsset.create({ publicId, kind: "video", state: "PENDING", uploadedBy: actor.id });
  const signed = mediaStorage.signVideoUpload(publicId);
  return { publicId, ...signed, maxBytes: MAX_VIDEO_BYTES, allowedFormats: ALLOWED_VIDEO_FORMATS };
}

/** Called when a video is saved: confirms with Cloudinary that the file really arrived, is allowed, and is not too big. */
export async function finalizeVideoUpload(publicId: string, actor: AuthUser): Promise<Asset> {
  const asset = await MediaAsset.findOne({ publicId, kind: "video", state: "PENDING", uploadedBy: actor.id });
  if (!asset) throw unavailable();

  const remote = await mediaStorage.getResource(publicId, "video");
  if (!remote) throw new AppError(422, "The video has not finished uploading", [{ field: "publicId", message: "Upload the video first" }]);

  const format = remote.format.toLowerCase();
  if (!(ALLOWED_VIDEO_FORMATS as readonly string[]).includes(format) || remote.bytes > MAX_VIDEO_BYTES) {
    await release([{ publicId, kind: "video" }]);
    throw new AppError(422, "Unsupported video format or file too large", [{ field: "publicId", message: "Use MP4, WebM or MOV up to 200 MB" }]);
  }
  asset.set({
    state: "READY", url: videoUrl(cloudName(), publicId), format, bytes: remote.bytes, duration: remote.duration, width: remote.width, height: remote.height,
  });
  await asset.save();
  return asset;
}

export const buildVideoUrls = (publicId: string) => ({ videoUrl: videoUrl(cloudName(), publicId), thumbnail: videoThumbnailUrl(cloudName(), publicId) });

// ---------------------------------------------------------------- housekeeping
/**
 * Removes uploads nobody used: READY files not attached within `maxAgeMs`, and unfinished video slots older than `pendingMaxAgeMs`.
 * Run daily (npm run media:cleanup).
 */
export async function cleanupOrphans(maxAgeMs = 24 * 3600_000, pendingMaxAgeMs = 2 * 3600_000): Promise<number> {
  const now = Date.now();
  const stale = await MediaAsset.find({
    attachedTo: null,
    $or: [
      { state: "READY", createdAt: mongoose.trusted({ $lt: new Date(now - maxAgeMs) }) },
      { state: "PENDING", createdAt: mongoose.trusted({ $lt: new Date(now - pendingMaxAgeMs) }) },
    ],
  });
  await release(stale.map((a) => ({ publicId: a.publicId, kind: a.kind })));
  return stale.length;
}
