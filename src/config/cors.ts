import type { CorsOptions } from "cors";
import { env } from "./env";
import { AppError } from "../utils/AppError";

/**
 * Strict allowlist: only the configured frontend origin(s) may call the API from a browser.
 * Requests with no Origin header (curl, server-to-server, health checks) pass CORS, but are
 * still subject to authentication, authorization and rate limiting like everything else.
 */
export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (!origin || env.FRONTEND_URL.includes(origin)) return callback(null, true);
    callback(new AppError(403, "Origin not allowed"));
  },
  credentials: false, // authentication uses Authorization headers only; no cookies are read or set
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Idempotency-Key"],
  exposedHeaders: ["X-Request-Id"],
  maxAge: 600,
};
