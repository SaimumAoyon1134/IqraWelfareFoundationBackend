import rateLimit from "express-rate-limit";
import { env } from "../config/env";

interface LimiterOptions {
  windowMs: number;
  limit: number;
  message?: string;
}

/** Factory so stricter limiters (login, password reset, uploads) can reuse the same response shape. */
export function createRateLimiter({ windowMs, limit, message }: LimiterOptions) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ success: false, message: message ?? "Too many requests. Please try again later.", errors: [] });
    },
  });
}

/** Global per-IP limiter. In-memory store: use a shared store (e.g. Redis) when running several instances. */
export const apiLimiter = createRateLimiter({ windowMs: env.RATE_LIMIT_WINDOW_MS, limit: env.RATE_LIMIT_MAX });

/** Stricter limiter for sign-in related endpoints (per IP). */
export const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === "test" ? 1000 : 30,
  message: "Too many sign-in attempts. Please try again later.",
});

/** Public contact form: a handful of messages per hour per IP. */
export const contactLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: env.NODE_ENV === "test" ? 1000 : 5,
  message: "Too many messages sent. Please try again later.",
});

/** Starting a payment creates records and calls the gateway: a few per hour per IP. */
export const checkoutLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: env.NODE_ENV === "test" ? 1000 : 10,
  message: "Too many payment attempts. Please try again later.",
});
export const statusLimiter = createRateLimiter({ windowMs: 60 * 1000, limit: env.NODE_ENV === "test" ? 1000 : 60 });
export const callbackLimiter = createRateLimiter({ windowMs: 60 * 1000, limit: env.NODE_ENV === "test" ? 1000 : 120 });
