export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
/** Enforced after upload (Cloudinary verifies the real size); oversize files are deleted. */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const MAX_FILES_PER_UPLOAD = 10;
/** Rejects "decompression bomb" images: 100 megapixels. */
export const MAX_IMAGE_PIXELS = 100_000_000;
export const ALLOWED_VIDEO_FORMATS = ["mp4", "webm", "mov"] as const;
/** First-line filter on the declared type. The real type is verified from the file's bytes. */
export const UPLOAD_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
/** Signed video upload slots a person may hold at once. */
export const PENDING_VIDEO_LIMIT = 5;
