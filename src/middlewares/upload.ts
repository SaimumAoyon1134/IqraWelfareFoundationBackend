import multer from "multer";
import { MAX_DOCUMENT_BYTES, MAX_FILES_PER_UPLOAD, UPLOAD_MIME_TYPES } from "../constants/media";
import { AppError } from "../utils/AppError";

/**
 * Multipart parsing, kept in memory (nothing is ever written to the server's disk, so there are no
 * client-chosen paths to traverse). Limits stop oversized or abusive requests early; the real file type
 * is verified later from the bytes (media.service.inspectFile).
 */
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_BYTES, files: MAX_FILES_PER_UPLOAD, fields: 12, fieldSize: 4 * 1024, parts: MAX_FILES_PER_UPLOAD + 12 },
  fileFilter: (_req, file, cb) => {
    if ((UPLOAD_MIME_TYPES as readonly string[]).includes(file.mimetype)) return cb(null, true);
    cb(new AppError(415, "This file type is not allowed"));
  },
});
