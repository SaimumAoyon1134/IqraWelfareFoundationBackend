import { vi } from "vitest";
import { AppError } from "../../src/utils/AppError";
import type { IdentityProvider, VerifiedIdentity } from "../../src/services/identity.service";

/** In-memory stand-in for Firebase: tests register tokens and decide who they belong to. */
const tokens = new Map<string, VerifiedIdentity>();

export function registerToken(uid: string, email: string, overrides: Partial<VerifiedIdentity> = {}): string {
  // Real Firebase ID tokens are base64url + dots. The uid/email contain characters ("@", ".") the server rightly refuses in a bearer token.
  const token = `token-${Buffer.from(uid).toString("base64url")}-${"x".repeat(24)}`;
  tokens.set(token, { uid, email, emailVerified: true, authTime: Math.floor(Date.now() / 1000), ...overrides });
  return token;
}

export const identityProvider = {
  verifyIdToken: vi.fn(async (token: string) => {
    const identity = tokens.get(token);
    if (!identity) throw AppError.unauthorized("Invalid or expired token");
    return identity;
  }),
  ensureUser: vi.fn(async (email: string) => ({ uid: `uid-${email}`, created: true })),
  deleteUser: vi.fn(async () => undefined),
  setDisabled: vi.fn(async () => undefined),
  revokeSessions: vi.fn(async () => undefined),
} satisfies IdentityProvider;

export function resetIdentityMock(): void {
  tokens.clear();
  for (const fn of Object.values(identityProvider)) fn.mockClear();
}
