import { getFirebaseAuth } from "../config/firebase";
import { AppError } from "../utils/AppError";
import { logger } from "../utils/logger";

/** What the rest of the app knows about a verified sign-in. Provider-agnostic on purpose. */
export interface VerifiedIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  /** Seconds since epoch of the user's last real authentication (password / SMS), not of token refresh */
  authTime: number;
  /** Present when the user completed SMS two-step verification, e.g. "phone" */
  secondFactor?: string;
  /** How the person signed in: "google.com", "password", "phone"... */
  signInProvider?: string;
}

export interface IdentityProvider {
  verifyIdToken(token: string): Promise<VerifiedIdentity>;
  /** Creates the sign-in account for an invited admin (or reuses a verified one). */
  ensureUser(email: string, name: string): Promise<{ uid: string; created: boolean }>;
  deleteUser(uid: string): Promise<void>;
  setDisabled(uid: string, disabled: boolean): Promise<void>;
  /** Invalidates all refresh tokens: every session of this user ends within the ID-token lifetime. */
  revokeSessions(uid: string): Promise<void>;
}

const codeOf = (err: unknown): string | undefined => (typeof err === "object" && err !== null ? (err as { code?: string }).code : undefined);

/** Provider outages and misconfiguration are logged in detail, but the client only sees a generic 502. */
function providerFailure(err: unknown, action: string): never {
  logger.error({ err, action }, "Identity provider error");
  throw new AppError(502, "Authentication service is temporarily unavailable");
}

export const identityProvider: IdentityProvider = {
  async verifyIdToken(token) {
    try {
      // checkRevoked = true: also rejects tokens of disabled users and revoked sessions.
      const d = await getFirebaseAuth().verifyIdToken(token, true);
      if (!d.email) throw new Error("token has no email");
      return {
        uid: d.uid,
        email: d.email.toLowerCase(),
        emailVerified: d.email_verified === true,
        authTime: d.auth_time,
        secondFactor: d.firebase.sign_in_second_factor,
        signInProvider: d.firebase.sign_in_provider,
      };
    } catch (err) {
      logger.debug({ code: codeOf(err) }, "ID token rejected");
      throw AppError.unauthorized("Invalid or expired token");
    }
  },

  async ensureUser(email, name) {
    const auth = getFirebaseAuth();
    try {
      try {
        const existing = await auth.getUserByEmail(email);
        // A VERIFIED account proves mailbox ownership: reuse it.
        if (existing.emailVerified) return { uid: existing.uid, created: false };
        // An UNVERIFIED account may have been pre-registered by someone who does not own the mailbox
        // ("pre-hijacking"). Remove it so only the real owner can set a password via the reset email.
        await auth.deleteUser(existing.uid);
      } catch (err) {
        if (codeOf(err) !== "auth/user-not-found") throw err;
      }
      const created = await auth.createUser({ email, displayName: name, emailVerified: false, disabled: false });
      return { uid: created.uid, created: true };
    } catch (err) {
      return providerFailure(err, "ensureUser");
    }
  },

  async deleteUser(uid) {
    try {
      await getFirebaseAuth().deleteUser(uid);
    } catch (err) {
      if (codeOf(err) !== "auth/user-not-found") providerFailure(err, "deleteUser");
    }
  },

  async setDisabled(uid, disabled) {
    try {
      await getFirebaseAuth().updateUser(uid, { disabled });
    } catch (err) {
      providerFailure(err, "setDisabled");
    }
  },

  async revokeSessions(uid) {
    try {
      await getFirebaseAuth().revokeRefreshTokens(uid);
    } catch (err) {
      providerFailure(err, "revokeSessions");
    }
  },
};
