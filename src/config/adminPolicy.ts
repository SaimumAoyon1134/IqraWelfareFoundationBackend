import { env } from "./env";

/**
 * True when this email may be an administrator (sign in or be created as one).
 * With ADMIN_ALLOWED_EMAILS empty there is no restriction; with it set, only the listed addresses qualify.
 */
export const isAdminEmailAllowed = (email: string): boolean =>
  env.ADMIN_ALLOWED_EMAILS.length === 0 || env.ADMIN_ALLOWED_EMAILS.includes(email.trim().toLowerCase());
