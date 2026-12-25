import "dotenv/config";
import { z } from "zod";

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),

    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\/.+/, "must start with mongodb:// or mongodb+srv://"),

    // Firebase Authentication (identity provider for administrators)
    FIREBASE_PROJECT_ID: z.string().min(1),
    FIREBASE_CLIENT_EMAIL: z.string().email().optional(),
    FIREBASE_PRIVATE_KEY: z
      .string()
      .regex(/-----BEGIN (RSA )?PRIVATE KEY-----/, "must be the service-account private key")
      .optional(),
    /** Local Firebase Auth emulator, e.g. 127.0.0.1:9099. Never allowed in production. */
    FIREBASE_AUTH_EMULATOR_HOST: z
      .string()
      .regex(/^[\w.-]+:\d+$/, "must look like 127.0.0.1:9099")
      .optional(),
    /** Require SMS two-step verification for privileged roles. Defaults to true in production. */
    ENFORCE_MFA: z.enum(["true", "false"]).optional(),
    /** Comma-separated emails. When set, ONLY these emails can sign in as administrators or be created as one. Empty: no restriction. */
    ADMIN_ALLOWED_EMAILS: z.string().optional(),
    /** Accept administrator sign-in only through Google. The Google account's own 2-Step Verification then replaces the SMS second step. */
    ADMIN_GOOGLE_ONLY: z.enum(["true", "false"]).optional(),

    FRONTEND_URL: z
      .string()
      .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean))
      .pipe(
        z
          .array(z.string().url())
          .min(1, "at least one origin is required")
          .refine(
            (list) => list.every((u) => new URL(u).origin === u),
            "each entry must be a bare origin such as https://example.org (no path, no trailing slash)",
          ),
      ),

    /** This API's own public origin (https://api.example.org). The payment gateway calls back to it. */
    API_PUBLIC_URL: z.string().url().optional(),
    SSLCOMMERZ_STORE_ID: z.string().optional(),
    SSLCOMMERZ_STORE_PASSWORD: z.string().optional(),
    SSLCOMMERZ_MODE: z.enum(["sandbox", "live"]).default("sandbox"),

    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),

    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),

    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.string().optional(),
    /** Where new contact-form messages are announced. Without it (or SMTP), messages are only stored. */
    CONTACT_NOTIFY_EMAIL: z.string().email().optional(),
  })
  .superRefine((cfg, ctx) => {
    if (!cfg.FIREBASE_AUTH_EMULATOR_HOST) {
      for (const key of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"] as const) {
        if (!cfg[key]) ctx.addIssue({ code: "custom", path: [key], message: "is required unless FIREBASE_AUTH_EMULATOR_HOST is set" });
      }
    }
    for (const email of (cfg.ADMIN_ALLOWED_EMAILS ?? "").split(",").map((e) => e.trim()).filter(Boolean)) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ctx.addIssue({ code: "custom", path: ["ADMIN_ALLOWED_EMAILS"], message: "contains an entry that is not an email address" });
    }
    const hasGateway = Boolean(cfg.SSLCOMMERZ_STORE_ID || cfg.SSLCOMMERZ_STORE_PASSWORD);
    if (hasGateway) {
      for (const key of ["SSLCOMMERZ_STORE_ID", "SSLCOMMERZ_STORE_PASSWORD", "API_PUBLIC_URL"] as const) {
        if (!cfg[key]) ctx.addIssue({ code: "custom", path: [key], message: "is required when the payment gateway is configured" });
      }
    }
    if (cfg.API_PUBLIC_URL && new URL(cfg.API_PUBLIC_URL).origin !== cfg.API_PUBLIC_URL) {
      ctx.addIssue({ code: "custom", path: ["API_PUBLIC_URL"], message: "must be a bare origin such as https://api.example.org (no path, no trailing slash)" });
    }
    if (cfg.NODE_ENV === "production") {
      if (cfg.API_PUBLIC_URL && !cfg.API_PUBLIC_URL.startsWith("https://")) {
        ctx.addIssue({ code: "custom", path: ["API_PUBLIC_URL"], message: "must use https in production" });
      }
      for (const key of ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const) {
        if (!cfg[key]) ctx.addIssue({ code: "custom", path: [key], message: "is required in production (media storage)" });
      }
      if (cfg.FIREBASE_AUTH_EMULATOR_HOST) {
        ctx.addIssue({ code: "custom", path: ["FIREBASE_AUTH_EMULATOR_HOST"], message: "must not be set in production" });
      }
      if (cfg.FRONTEND_URL.some((u) => !u.startsWith("https://"))) {
        ctx.addIssue({ code: "custom", path: ["FRONTEND_URL"], message: "must use https in production" });
      }
    }
  })
  .transform((cfg) => ({
    ...cfg,
    ENFORCE_MFA: cfg.ENFORCE_MFA === undefined ? cfg.NODE_ENV === "production" : cfg.ENFORCE_MFA === "true",
    ADMIN_ALLOWED_EMAILS: (cfg.ADMIN_ALLOWED_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean),
    ADMIN_GOOGLE_ONLY: cfg.ADMIN_GOOGLE_ONLY === "true",
  }));

export type Env = z.infer<typeof schema>;

export class EnvValidationError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "EnvValidationError";
    this.problems = problems;
  }
}

/**
 * Validates a set of environment variables. Empty strings count as "not set".
 * The error lists variable NAMES and rules only, never the values (they may be secrets).
 */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    throw new EnvValidationError(result.error.issues.map((i) => `${i.path.join(".") || "(env)"}: ${i.message}`));
  }
  return result.data;
}

function loadEnv(): Env {
  try {
    return parseEnv(process.env);
  } catch (err) {
    if (err instanceof EnvValidationError) {
      console.error(err.message); // eslint-disable-line no-console
      process.exit(1);
    }
    throw err;
  }
}

/** Validated, typed configuration. Importing this module fails fast on bad configuration. */
export const env: Env = loadEnv();
