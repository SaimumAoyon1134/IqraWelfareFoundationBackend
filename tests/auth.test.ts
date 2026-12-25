import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { AuditLog } from "../src/modules/audit/audit.model";
import { User } from "../src/modules/users/user.model";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { identityProvider, registerToken, resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));

const app = createApp();
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const setMfa = (on: boolean) => ((env as { ENFORCE_MFA: boolean }).ENFORCE_MFA = on);

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
  setMfa(false);
});

describe("token handling", () => {
  it("rejects a request without a token", async () => {
    const res = await request(app).get("/api/v1/auth/me").expect(401);
    expect(res.body.success).toBe(false);
  });

  it("rejects a malformed Authorization header", async () => {
    await request(app).get("/api/v1/auth/me").set("Authorization", "Token abcdefghijklmnopqrstuvwxyz").expect(401);
    await request(app).get("/api/v1/auth/me").set("Authorization", "Bearer short").expect(401);
  });

  it("rejects a token the identity provider does not accept (expired, forged, revoked)", async () => {
    const res = await request(app).get("/api/v1/auth/me").set(bearer("forged-token-aaaaaaaaaaaaaaaaaaaa")).expect(401);
    expect(res.body.message).toBe("Invalid or expired token");
  });
});

describe("POST /auth/session", () => {
  it("signs in an active administrator and returns role and permissions without internal identifiers", async () => {
    const { token } = await loginAs("EDITOR");
    const res = await request(app).post("/api/v1/auth/session").set(bearer(token)).expect(200);
    expect(res.body.data.role).toBe("EDITOR");
    expect(res.body.data.permissions).toContain("news:create");
    expect(res.body.data.permissions).not.toContain("news:publish");
    expect(JSON.stringify(res.body)).not.toMatch(/firebaseUid|uid-/);
    expect((await User.findOne({ email: "editor@example.org" }))?.lastLoginAt).toBeInstanceOf(Date);
    expect(await AuditLog.countDocuments({ action: "LOGIN_SUCCESS" })).toBe(1);
  });

  it("denies a valid Firebase user who is not an administrator, and audits it", async () => {
    const token = registerToken("stranger", "stranger@example.org");
    const res = await request(app).post("/api/v1/auth/session").set(bearer(token)).expect(403);
    expect(res.body.code).toBe("ACCESS_DENIED");
    const log = await AuditLog.findOne({ action: "LOGIN_DENIED" });
    expect(log?.metadata).toEqual({ reason: "NO_ADMIN_RECORD" });
    expect(log?.actorEmail).toBe("stranger@example.org");
    expect(JSON.stringify(log?.toObject())).not.toContain(token);
  });

  it("answers identically for unknown and deactivated accounts (no enumeration)", async () => {
    const unknown = await request(app).post("/api/v1/auth/session").set(bearer(registerToken("ghost", "ghost@example.org")));
    const { token } = await loginAs("ADMIN", { isActive: false });
    const deactivated = await request(app).post("/api/v1/auth/session").set(bearer(token));
    expect(deactivated.status).toBe(unknown.status);
    expect(deactivated.body.message).toBe(unknown.body.message);
    expect(deactivated.body.code).toBe(unknown.body.code);
    expect((await AuditLog.findOne({ "metadata.reason": "ACCOUNT_DEACTIVATED" }))?.action).toBe("LOGIN_DENIED");
  });

  it("requires a verified email address", async () => {
    const { token } = await loginAs("ADMIN", { identity: { emailVerified: false } });
    const res = await request(app).post("/api/v1/auth/session").set(bearer(token)).expect(403);
    expect(res.body.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("requires SMS two-step verification for privileged roles when enforced", async () => {
    setMfa(true);
    const finance = await loginAs("FINANCE_ADMIN");
    const res = await request(app).post("/api/v1/auth/session").set(bearer(finance.token)).expect(403);
    expect(res.body.code).toBe("MFA_REQUIRED");

    const withMfa = await loginAs("SUPER_ADMIN", { identity: { secondFactor: "phone" } });
    await request(app).post("/api/v1/auth/session").set(bearer(withMfa.token)).expect(200);

    const editor = await loginAs("EDITOR"); // roles outside MFA_REQUIRED_ROLES are unaffected
    await request(app).post("/api/v1/auth/session").set(bearer(editor.token)).expect(200);
  });
});

describe("GET /auth/me and POST /auth/logout", () => {
  it("returns the caller's own profile", async () => {
    const { token } = await loginAs("VIEWER");
    const res = await request(app).get("/api/v1/auth/me").set(bearer(token)).expect(200);
    expect(res.body.data.email).toBe("viewer@example.org");
  });

  it("applies deactivation immediately, even with a still-valid token", async () => {
    const { token, user } = await loginAs("ADMIN");
    await request(app).get("/api/v1/auth/me").set(bearer(token)).expect(200);
    await User.updateOne({ _id: user._id }, { $set: { isActive: false } });
    await request(app).get("/api/v1/auth/me").set(bearer(token)).expect(403);
  });

  it("applies role changes immediately", async () => {
    const { token, user } = await loginAs("VIEWER");
    await User.updateOne({ _id: user._id }, { $set: { role: "ADMIN" } });
    const res = await request(app).get("/api/v1/auth/me").set(bearer(token)).expect(200);
    expect(res.body.data.role).toBe("ADMIN");
  });

  it("logout revokes the user's sessions and is audited", async () => {
    const { token } = await loginAs("EDITOR");
    await request(app).post("/api/v1/auth/logout").set(bearer(token)).expect(200);
    expect(identityProvider.revokeSessions).toHaveBeenCalledWith("uid-editor@example.org");
    expect(await AuditLog.countDocuments({ action: "LOGOUT" })).toBe(1);
  });
});
