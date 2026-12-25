import type { RequestHandler } from "express";
import { AppError } from "../utils/AppError";
import { findUnsafeKey } from "../utils/safeKeys";
import { logger } from "../utils/logger";

/**
 * Rejects JSON bodies containing Mongo operators, dotted keys or prototype-pollution keys.
 * (Query strings use Express's "simple" parser, which never builds nested objects, and are
 * additionally validated field by field with Zod before use.)
 */
export const rejectUnsafePayload: RequestHandler = (req, _res, next) => {
  const hit = findUnsafeKey(req.body);
  if (hit) {
    logger.warn({ requestId: req.id, path: req.path, key: hit }, "Rejected request with unsafe key");
    return next(AppError.badRequest("Invalid request payload"));
  }
  next();
};
