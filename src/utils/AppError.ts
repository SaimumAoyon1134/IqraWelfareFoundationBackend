import type { ErrorDetail } from "../types/api";

/** An expected, client-safe error. Anything that is not an AppError is treated as a 500. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly errors: ErrorDetail[];
  /** Stable machine-readable code the frontend can branch on (e.g. "MFA_REQUIRED") */
  readonly code?: string;

  constructor(statusCode: number, message: string, errors: ErrorDetail[] = [], code?: string) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.errors = errors;
    if (code !== undefined) this.code = code;
    Error.captureStackTrace?.(this, AppError);
  }

  static badRequest(message = "Bad request", errors?: ErrorDetail[]) { return new AppError(400, message, errors); }
  static unauthorized(message = "Authentication required", code?: string) { return new AppError(401, message, [], code); }
  static forbidden(message = "You do not have permission to perform this action", code?: string) { return new AppError(403, message, [], code); }
  static notFound(message = "Resource not found") { return new AppError(404, message); }
  static conflict(message = "Resource already exists") { return new AppError(409, message); }
}
