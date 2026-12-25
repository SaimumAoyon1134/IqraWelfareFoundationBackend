import type { Permission, Role } from "../../constants/permissions";

/** The authenticated administrator attached to `req.user`. */
export interface AuthUser {
  id: string;
  firebaseUid: string;
  email: string;
  name: string;
  role: Role;
  permissions: readonly Permission[];
  /** Seconds since epoch of the last real sign-in (used to demand a fresh login for sensitive actions) */
  authTime: number;
}

export type DenyReason = "EMAIL_NOT_VERIFIED" | "NO_ADMIN_RECORD" | "ACCOUNT_DEACTIVATED" | "MFA_REQUIRED" | "GOOGLE_REQUIRED";
