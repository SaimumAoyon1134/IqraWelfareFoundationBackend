import rateLimit from "express-rate-limit";
import { env } from "../config/env";

/** Per-administrator (falls back to IP) cap on upload requests, so a stolen or careless account cannot flood storage. */
export const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === "test" ? 1000 : 40,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? req.ip ?? "unknown",
  handler: (_req, res) => {
    res.status(429).json({ success: false, message: "Too many uploads. Please try again later.", errors: [] });
  },
});
