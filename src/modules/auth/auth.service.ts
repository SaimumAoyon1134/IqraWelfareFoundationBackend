import type { Request } from "express";
import { MFA_REQUIRED_ROLES, ROLE_PERMISSIONS } from "../../constants/permissions";
import { isAdminEmailAllowed } from "../../config/adminPolicy";
import { env } from "../../config/env";
import { identityProvider, type VerifiedIdentity } from "../../services/identity.service";
import { AppError } from "../../utils/AppError";
import { recordAudit } from "../audit/audit.service";
import { User } from "../users/user.model";
import { toUserDto, type SessionDto } from "../users/user.types";
import type { AuthUser, DenyReason } from "./auth.types";

type Resolution = { ok: true; user: AuthUser } | { ok: false; reason: DenyReason; email: string };

/**
 * Turns a verified Firebase identity into an administrator, or says why not.
 * Firebase proves WHO the person is; this database decides WHETHER they are an administrator and WHAT they may do.
 */
export async function resolveAdmin(identity: VerifiedIdentity): Promise<Resolution> {
  const deny = (reason: DenyReason): Resolution => ({ ok: false, reason, email: identity.email });

  if (!identity.emailVerified) return deny("EMAIL_NOT_VERIFIED");

  const user = await User.findOne({ firebaseUid: identity.uid });
  if (!user) return deny("NO_ADMIN_RECORD");
  if (!user.isActive) return deny("ACCOUNT_DEACTIVATED");
  // Single-administrator mode: an address outside the allowed list is treated exactly like "no administrator record".
  if (!isAdminEmailAllowed(user.email)) return deny("NO_ADMIN_RECORD");

  // Only somebody who IS an administrator learns that the sign-in method matters.
  if (env.ADMIN_GOOGLE_ONLY && identity.signInProvider !== "google.com") return deny("GOOGLE_REQUIRED");
  // With Google-only sign-in the Google account's own 2-Step Verification is the second step, so no SMS step is demanded.
  const needsSecondStep = env.ENFORCE_MFA && !env.ADMIN_GOOGLE_ONLY && MFA_REQUIRED_ROLES.includes(user.role);
  if (needsSecondStep && !identity.secondFactor) return deny("MFA_REQUIRED");

  return {
    ok: true,
    user: {
      id: String(user._id),
      firebaseUid: user.firebaseUid,
      email: user.email,
      name: user.name,
      role: user.role,
      permissions: ROLE_PERMISSIONS[user.role],
      authTime: identity.authTime,
    },
  };
}

/**
 * Client-facing errors. Missing record and deactivated account are deliberately indistinguishable
 * (no account enumeration); the real reason goes to the audit log only.
 */
export function denyToError(reason: DenyReason): AppError {
  switch (reason) {
    case "EMAIL_NOT_VERIFIED":
      return AppError.forbidden("Please verify your email address before signing in", "EMAIL_NOT_VERIFIED");
    case "GOOGLE_REQUIRED":
      return AppError.forbidden("Please sign in with Google", "GOOGLE_REQUIRED");
    case "MFA_REQUIRED":
      return AppError.forbidden("Two-step verification (SMS) is required for your role", "MFA_REQUIRED");
    default:
      return AppError.forbidden("Access denied", "ACCESS_DENIED");
  }
}

/** Called once after the Firebase sign-in on the client. Records the outcome in the audit log. */
export async function establishSession(identity: VerifiedIdentity, req: Request): Promise<SessionDto> {
  const result = await resolveAdmin(identity);
  if (!result.ok) {
    await recordAudit({ action: "LOGIN_DENIED", actor: { email: result.email }, metadata: { reason: result.reason }, req });
    throw denyToError(result.reason);
  }
  await User.updateOne({ _id: result.user.id }, { $set: { lastLoginAt: new Date() } });
  await recordAudit({ action: "LOGIN_SUCCESS", actor: result.user, req });
  return getProfile(result.user.id);
}

export async function getProfile(userId: string): Promise<SessionDto> {
  const user = await User.findById(userId);
  if (!user) throw AppError.unauthorized();
  return { ...toUserDto(user), permissions: ROLE_PERMISSIONS[user.role] };
}

/** Ends every session of this administrator (Firebase revokes refresh tokens per user, not per device). */
export async function logout(actor: AuthUser, req: Request): Promise<void> {
  await identityProvider.revokeSessions(actor.firebaseUid);
  await recordAudit({ action: "LOGOUT", actor, req });
}
