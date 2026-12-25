import type { Request, RequestHandler } from "express";
import { denyToError, resolveAdmin } from "../modules/auth/auth.service";
import type { AuthUser } from "../modules/auth/auth.types";
import { identityProvider, type VerifiedIdentity } from "../services/identity.service";
import { AppError } from "../utils/AppError";

const BEARER = /^Bearer ([A-Za-z0-9._~+/=-]{20,4096})$/;

/** Extracts and verifies the Firebase ID token from `Authorization: Bearer <token>`. */
export async function verifyBearer(req: Request): Promise<VerifiedIdentity> {
  const header = req.header("authorization");
  const token = header ? BEARER.exec(header)?.[1] : undefined;
  if (!token) throw AppError.unauthorized();
  return identityProvider.verifyIdToken(token);
}

/**
 * Protects private routes. Every request re-checks the database, so a role change or deactivation
 * takes effect immediately, not when the token expires.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const identity = await verifyBearer(req);
  const result = await resolveAdmin(identity);
  if (!result.ok) throw denyToError(result.reason);
  req.user = result.user;
  next();
};

export function requireUser(req: Request): AuthUser {
  if (!req.user) throw AppError.unauthorized();
  return req.user;
}

/**
 * For sensitive actions: the user must have actually signed in recently (a refreshed ID token is not enough).
 * The frontend reacts to code REAUTH_REQUIRED by asking for the password again.
 */
export const requireRecentAuth =
  (maxAgeSeconds = 300): RequestHandler =>
  (req, _res, next) => {
    const user = req.user;
    if (!user) return next(AppError.unauthorized());
    if (Date.now() / 1000 - user.authTime > maxAgeSeconds) {
      return next(AppError.unauthorized("Please sign in again to confirm this action", "REAUTH_REQUIRED"));
    }
    next();
  };
