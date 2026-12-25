import pino from "pino";
import { env } from "../config/env";

/**
 * Structured JSON logger. Credentials, tokens and personal data are redacted.
 * Still: never pass secrets or donor details to the logger on purpose.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: "iqra-welfare-api" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "*.password",
      "*.passwordHash",
      "*.token",
      "*.accessToken",
      "*.refreshToken",
      "*.donorEmail",
      "*.donorPhone",
      "*.email",
      "*.phone",
    ],
    censor: "[REDACTED]",
  },
});
