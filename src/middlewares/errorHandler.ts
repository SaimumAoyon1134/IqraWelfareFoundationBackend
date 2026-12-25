import type { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import multer from "multer";
import { ZodError } from "zod";
import { env } from "../config/env";
import { AppError } from "../utils/AppError";
import { logger } from "../utils/logger";
import type { ErrorBody, ErrorDetail } from "../types/api";

export const notFound: RequestHandler = (_req, _res, next) => next(AppError.notFound());

const isDuplicateKey = (err: unknown): boolean => typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000;
const bodyParserType = (err: unknown): string | undefined => (typeof err === "object" && err !== null ? (err as { type?: string }).type : undefined);

/** Client errors raised by Express or body-parser carry their own 4xx status (http-errors style). */
const clientStatus = (err: unknown): number | undefined => {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as { status?: unknown; statusCode?: unknown };
  const s = e.status ?? e.statusCode;
  return typeof s === "number" && s >= 400 && s < 500 ? s : undefined;
};
const CLIENT_MESSAGES: Record<number, string> = { 400: "Bad request", 404: "Not found", 413: "Request body too large", 415: "Unsupported media type", 431: "Request headers too large" };

/**
 * Last middleware. Maps known errors to safe messages and status codes.
 * Anything unexpected becomes a generic 500: no stack trace, query, or database detail leaves the server.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);

  let status = 500;
  let message = "Internal server error";
  let errors: ErrorDetail[] = [];
  let code: string | undefined;

  if (err instanceof AppError) {
    status = err.statusCode;
    message = err.message;
    errors = err.errors;
    code = err.code;
  } else if (err instanceof ZodError) {
    status = 422;
    message = "Validation failed";
    errors = err.issues.map((i) => ({ field: i.path.join(".") || undefined, message: i.message }));
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 422;
    message = "Validation failed";
    errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
  } else if (err instanceof multer.MulterError) {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    message = err.code === "LIMIT_FILE_SIZE" ? "File too large" : "Invalid upload";
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = "Invalid identifier or value";
  } else if (isDuplicateKey(err)) {
    status = 409;
    message = "Resource already exists";
  } else if (bodyParserType(err) === "entity.parse.failed") {
    status = 400;
    message = "Malformed JSON body";
  } else if (bodyParserType(err) === "entity.too.large") {
    status = 413;
    message = "Request body too large";
  } else if (clientStatus(err) !== undefined) {
    // e.g. a malformed %-escape in the URL (400) or an unsupported charset (415): the client's mistake, not a server fault.
    status = clientStatus(err) as number;
    message = CLIENT_MESSAGES[status] ?? "Request could not be processed";
  }

  if (status >= 500) logger.error({ err, requestId: req.id }, "Unhandled error");
  else logger.debug({ requestId: req.id, status, message }, "Request rejected");

  const body: ErrorBody = { success: false, message, errors, ...(code && { code }), requestId: req.id };
  // Defensive: never leak internals in production even if a future branch forgets to.
  if (env.NODE_ENV === "production" && status >= 500) body.message = "Internal server error";
  res.status(status).json(body);
};
