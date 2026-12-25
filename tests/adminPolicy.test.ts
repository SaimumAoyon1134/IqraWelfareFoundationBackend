import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { isAdminEmailAllowed } from "../src/config/adminPolicy";
import { env } from "../src/config/env";
import { User } from "../src/modules/users/user.model";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { identityProvider, registerToken, resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const policy = env as unknown as { ADMIN_ALLOWED_EMAILS: string[]; ADMIN_GOOGLE_ONLY: boolean; ENFORCE_MFA: boolean };
const original = { ADMIN_ALLOWED_EMAILS: [...policy.ADMIN_ALLOWED_EMAILS], ADMIN_GOOGLE_ONLY: policy.ADMIN_GOOGLE_ONLY, ENFORCE_MFA: policy.ENFORCE_MFA };

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
});
afterEach(() => { Object.assign(policy, { ...original, ADMIN_ALLOWED_EMAILS: [...original.ADMIN_ALLOWED_EMAILS] }); });

describe("isAdminEmailAllowed", () => {
  it("allows everyone when the list is empty, and only listed addresses (any capitals, any spaces) otherwise", () => {
    policy.ADMIN_ALLOWED_EMAILS = [];
    expect(isAdminEmailAllowed("anyone@example.org")).toBe(true);
    policy.ADMIN_ALLOWED_EMAILS = ["owner@example.org"];
    expect(isAdminEmailAllowed("owner@example.org")).toBe(true);
    expect(isAdminEmailAllowed("  Owner@Example.ORG ")).toBe(true);
    for (const other of ["other@example.org", "owner@example.org.evil.example", "xowner@example.org", ""]) expect(isAdminEmailAllowed(other)).toBe(false);
  });
});

describe("only the allowed email can be an administrator", () => {
  const invite = (token: string, email: string) => request(app).post("/api/v1/users").set(bearer(token)).send({ email, name: "Another Person", role: "EDITOR" });

  it("refuses to create anyone else, and creates nothing at Firebase either", async () => {
    policy.ADMIN_ALLOWED_EMAILS = ["owner@example.org"];
    const owner = await loginAs("SUPER_ADMIN", { email: "owner@example.org" });
    const res = await invite(owner.token, "other@example.org").expect(403);
    expect(res.body.code).toBe("ADMIN_EMAIL_NOT_ALLOWED");
    expect(identityProvider.ensureUser).not.toHaveBeenCalled();
    expect(await User.countDocuments()).toBe(1);

    policy.ADMIN_ALLOWED_EMAILS = ["owner@example.org", "second@example.org"];
    await invite(owner.token, "second@example.org").expect(201);
  });

  it("stops an existing administrator record outside the list from signing in", async () => {
    const owner = await loginAs("SUPER_ADMIN", { email: "owner@example.org" });
    const other = await loginAs("ADMIN", { email: "other@example.org" });
    await request(app).get("/api/v1/auth/me").set(bearer(other.token)).expect(200); // no restriction yet

    policy.ADMIN_ALLOWED_EMAILS = ["owner@example.org"];
    for (const path of ["/auth/me", "/dashboard/overview"]) {
      const res = await request(app).get(`/api/v1${path}`).set(bearer(other.token)).expect(403);
      expect(res.body.code).toBe("ACCESS_DENIED"); // the same answer as an unknown account
    }
    expect((await request(app).post("/api/v1/auth/session").set(bearer(other.token)).expect(403)).body.code).toBe("ACCESS_DENIED");
    await request(app).get("/api/v1/auth/me").set(bearer(owner.token)).expect(200);
  });
});

describe("Google-only sign-in", () => {
  const session = (token: string) => request(app).post("/api/v1/auth/session").set(bearer(token));

  it("accepts a password sign-in while the setting is off", async () => {
    const { token } = await loginAs("SUPER_ADMIN", { identity: { signInProvider: "password" } });
    await session(token).expect(200);
  });

  it("refuses every other sign-in method once it is on, and says why only to a real administrator", async () => {
    policy.ADMIN_GOOGLE_ONLY = true;
    const viaPassword = await loginAs("SUPER_ADMIN", { identity: { signInProvider: "password" } });
    expect((await session(viaPassword.token).expect(403)).body.code).toBe("GOOGLE_REQUIRED");
    expect((await request(app).get("/api/v1/dashboard/overview").set(bearer(viaPassword.token)).expect(403)).body.code).toBe("GOOGLE_REQUIRED");

    const viaGoogle = await loginAs("EDITOR", { identity: { signInProvider: "google.com" } });
    await session(viaGoogle.token).expect(200);

    // someone who is not an administrator learns nothing about the policy
    const ghost = registerToken("uid-ghost", "ghost@example.org", { signInProvider: "password" });
    expect((await session(ghost).expect(403)).body.code).toBe("ACCESS_DENIED");
  });

  it("treats the Google account's own 2-Step Verification as the second step, and only then", async () => {
    policy.ENFORCE_MFA = true;
    const google = (email: string) => loginAs("SUPER_ADMIN", { email, identity: { signInProvider: "google.com" } });

    policy.ADMIN_GOOGLE_ONLY = false;
    expect((await session((await google("a@example.org")).token).expect(403)).body.code).toBe("MFA_REQUIRED"); // SMS still demanded

    policy.ADMIN_GOOGLE_ONLY = true;
    await session((await google("b@example.org")).token).expect(200);

    // an SMS code never rescues a password sign-in when Google is required
    const pw = await loginAs("SUPER_ADMIN", { email: "c@example.org", identity: { signInProvider: "password", secondFactor: "phone" } });
    expect((await session(pw.token).expect(403)).body.code).toBe("GOOGLE_REQUIRED");
  });
});
