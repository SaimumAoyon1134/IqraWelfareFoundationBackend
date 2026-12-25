import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { ROLES } from "../src/constants/permissions";
import { AuditLog } from "../src/modules/audit/audit.model";
import { User } from "../src/modules/users/user.model";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { identityProvider, resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));

const app = createApp();
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
});

describe("authorization on /users", () => {
  it.each(ROLES.filter((r) => r !== "SUPER_ADMIN"))("forbids %s", async (role) => {
    const { token } = await loginAs(role);
    await request(app).get("/api/v1/users").set(bearer(token)).expect(403);
    await request(app).post("/api/v1/users").set(bearer(token)).send({ email: "x@example.org", name: "Xx", role: "VIEWER" }).expect(403);
  });

  it("requires authentication", async () => {
    await request(app).get("/api/v1/users").expect(401);
  });

  it("records permission denials in the audit log", async () => {
    const { token } = await loginAs("EDITOR");
    await request(app).get("/api/v1/users").set(bearer(token)).expect(403);
    expect(await AuditLog.countDocuments({ action: "PERMISSION_DENIED" })).toBe(1);
  });
});

describe("listing and reading administrators", () => {
  it("lists with pagination and filters, and never exposes the Firebase uid", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    await loginAs("EDITOR");
    await loginAs("VIEWER");
    const res = await request(app).get("/api/v1/users?limit=2").set(bearer(token)).expect(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.pagination).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(JSON.stringify(res.body)).not.toMatch(/firebaseUid|uid-/);

    const filtered = await request(app).get("/api/v1/users?role=EDITOR").set(bearer(token)).expect(200);
    expect(filtered.body.data.map((u: { role: string }) => u.role)).toEqual(["EDITOR"]);
  });

  it("treats the search text literally (no regex injection)", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    const res = await request(app).get("/api/v1/users").query({ search: ".*" }).set(bearer(token)).expect(200);
    expect(res.body.data).toHaveLength(0);
  });

  it("rejects unknown or malformed query parameters", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    await request(app).get("/api/v1/users?limit=1000").set(bearer(token)).expect(422);
    await request(app).get("/api/v1/users?role[$ne]=ADMIN").set(bearer(token)).expect(422);
  });

  it("returns 422 for a malformed id and 404 for an unknown one", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    await request(app).get("/api/v1/users/not-an-id").set(bearer(token)).expect(422);
    await request(app).get("/api/v1/users/64b7f0f0f0f0f0f0f0f0f0f0").set(bearer(token)).expect(404);
  });
});

describe("inviting administrators", () => {
  const body = { email: "New.Person@Example.org", name: "New Person", role: "EDITOR" };

  it("creates an administrator, normalises the email and audits it", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    const res = await request(app).post("/api/v1/users").set(bearer(token)).send(body).expect(201);
    expect(res.body.data).toMatchObject({ email: "new.person@example.org", role: "EDITOR", isActive: true });
    expect(identityProvider.ensureUser).toHaveBeenCalledWith("new.person@example.org", "New Person");
    expect(JSON.stringify(res.body)).not.toMatch(/firebaseUid|uid-/);
    expect(await AuditLog.countDocuments({ action: "USER_CREATED" })).toBe(1);
  });

  it("rejects duplicates with 409", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    await request(app).post("/api/v1/users").set(bearer(token)).send(body).expect(201);
    await request(app).post("/api/v1/users").set(bearer(token)).send(body).expect(409);
  });

  it("validates input strictly", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    const post = (b: object) => request(app).post("/api/v1/users").set(bearer(token)).send(b);
    await post({ ...body, role: "GOD" }).expect(422);
    await post({ ...body, email: "not-an-email" }).expect(422);
    await post({ ...body, isActive: false }).expect(422); // unknown field
    await post({ ...body, role: { $ne: "VIEWER" } }).expect(400); // operator injection
  });

  it("removes the identity-provider account it just created if saving the administrator fails", async () => {
    const { token, user } = await loginAs("SUPER_ADMIN");
    identityProvider.ensureUser.mockResolvedValueOnce({ uid: user.firebaseUid, created: true }); // collides with an existing uid
    await request(app).post("/api/v1/users").set(bearer(token)).send(body).expect(409);
    expect(identityProvider.deleteUser).toHaveBeenCalledWith(user.firebaseUid);
  });

  it("demands a recent sign-in for sensitive actions", async () => {
    const stale = Math.floor(Date.now() / 1000) - 3600;
    const { token } = await loginAs("SUPER_ADMIN", { identity: { authTime: stale } });
    const res = await request(app).post("/api/v1/users").set(bearer(token)).send(body).expect(401);
    expect(res.body.code).toBe("REAUTH_REQUIRED");
    await request(app).get("/api/v1/users").set(bearer(token)).expect(200); // reads do not need it
  });
});

describe("changing and deactivating administrators", () => {
  it("changes a role", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    const { user } = await loginAs("VIEWER");
    const res = await request(app).patch(`/api/v1/users/${user._id}`).set(bearer(token)).send({ role: "EDITOR" }).expect(200);
    expect(res.body.data.role).toBe("EDITOR");
  });

  it("refuses self-demotion and self-deactivation", async () => {
    const { token, user } = await loginAs("SUPER_ADMIN");
    await loginAs("SUPER_ADMIN", { email: "second@example.org" }); // so the 'last super admin' rule is not what blocks us
    await request(app).patch(`/api/v1/users/${user._id}`).set(bearer(token)).send({ role: "ADMIN" }).expect(409);
    await request(app).patch(`/api/v1/users/${user._id}/deactivate`).set(bearer(token)).expect(409);
  });

  it("allows demoting another SUPER_ADMIN while the caller remains one", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    const { user: other } = await loginAs("SUPER_ADMIN", { email: "other@example.org" });
    const res = await request(app).patch(`/api/v1/users/${other._id}`).set(bearer(token)).send({ role: "ADMIN" }).expect(200);
    expect(res.body.data.role).toBe("ADMIN");
    expect(await User.countDocuments({ role: "SUPER_ADMIN", isActive: true })).toBe(1);
  });

  it("deactivates: blocks the account at once, disables and signs out the identity, and audits", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    const target = await loginAs("EDITOR");
    await request(app).patch(`/api/v1/users/${target.user._id}/deactivate`).set(bearer(token)).expect(200);
    expect(identityProvider.setDisabled).toHaveBeenCalledWith(target.user.firebaseUid, true);
    expect(identityProvider.revokeSessions).toHaveBeenCalledWith(target.user.firebaseUid);
    await request(app).get("/api/v1/auth/me").set(bearer(target.token)).expect(403);
    expect(await AuditLog.countDocuments({ action: "USER_DEACTIVATED" })).toBe(1);

    await request(app).patch(`/api/v1/users/${target.user._id}/activate`).set(bearer(token)).expect(200);
    expect(identityProvider.setDisabled).toHaveBeenCalledWith(target.user.firebaseUid, false);
    await request(app).get("/api/v1/auth/me").set(bearer(target.token)).expect(200);
  });

  it("revokes all sessions of a user on request", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    const target = await loginAs("ADMIN");
    await request(app).post(`/api/v1/users/${target.user._id}/revoke-sessions`).set(bearer(token)).expect(200);
    expect(identityProvider.revokeSessions).toHaveBeenCalledWith(target.user.firebaseUid);
  });
});

describe("audit log API", () => {
  it("is readable by SUPER_ADMIN only and filterable", async () => {
    const admin = await loginAs("SUPER_ADMIN");
    const editor = await loginAs("EDITOR");
    await request(app).post("/api/v1/auth/session").set(bearer(editor.token)).expect(200);

    await request(app).get("/api/v1/audit-logs").set(bearer(editor.token)).expect(403);
    const res = await request(app).get("/api/v1/audit-logs?action=LOGIN_SUCCESS").set(bearer(admin.token)).expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].actorEmail).toBe("editor@example.org");
    await request(app).get("/api/v1/audit-logs?from=not-a-date").set(bearer(admin.token)).expect(422);
  });

  it("cannot be modified or deleted through the application", async () => {
    await AuditLog.create({ action: "LOGOUT", actorEmail: "a@example.org" });
    await expect(AuditLog.updateOne({}, { $set: { actorEmail: "b@example.org" } })).rejects.toThrow(/immutable/);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/immutable/);
    const doc = await AuditLog.findOne();
    doc!.actorEmail = "c@example.org";
    await expect(doc!.save()).rejects.toThrow(/immutable/);
    expect(await User.countDocuments()).toBe(0);
  });
});
