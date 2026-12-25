import { readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { AuditLog } from "../src/modules/audit/audit.model";
import { Campaign } from "../src/modules/campaigns/campaign.model";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));

const app = createApp();
const ORIGIN = "http://localhost:5173";
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const OBJECT_ID = "64b7f0f0f0f0f0f0f0f0f0f0";

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
});

describe("response headers", () => {
  it("sends the standard protective headers and hides the framework", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["strict-transport-security"]).toBeDefined();
    expect(res.headers["content-security-policy"]).toBeDefined();
    expect(res.headers["x-frame-options"]).toBeDefined();
    expect(res.headers["x-request-id"]).toBeDefined();
  });
});

describe("CORS", () => {
  it("answers only the configured website, never with a wildcard and never with credentials", async () => {
    const res = await request(app).get("/api/v1/news").set("Origin", ORIGIN).expect(200);
    expect(res.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it.each([
    ["another site", "https://evil.example"],
    ["a look-alike with a suffix", `${ORIGIN}.evil.example`],
    ["a look-alike with user info", "http://localhost:5173@evil.example"],
    ["the literal origin 'null' (sandboxed frames, local files)", "null"],
    ["http instead of https for a production-style origin", "http://iqra.example"],
  ])("refuses %s", async (_name, origin) => {
    const res = await request(app).get("/api/v1/news").set("Origin", origin).expect(403);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    await request(app).options("/api/v1/donations/checkout").set("Origin", origin).set("Access-Control-Request-Method", "POST").expect(403);
  });

  it("answers a preflight for the website with exactly the methods and headers the API uses", async () => {
    const res = await request(app)
      .options("/api/v1/donations/checkout")
      .set("Origin", ORIGIN)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type,idempotency-key,authorization")
      .expect(204);
    const allowHeaders = String(res.headers["access-control-allow-headers"]).toLowerCase();
    expect(allowHeaders).toContain("authorization");
    expect(allowHeaders).toContain("idempotency-key");
    expect(String(res.headers["access-control-allow-methods"])).toContain("PATCH");
    expect(String(res.headers["access-control-allow-methods"])).not.toMatch(/PUT/);
  });
});

describe("hostile credentials", () => {
  const target = "/api/v1/dashboard/overview";
  it.each([
    ["no header", undefined],
    ["the scheme alone", "Bearer"],
    ["an empty token", "Bearer "],
    ["a token that is too short", "Bearer abc"],
    ["a lower-case scheme", `bearer ${"a".repeat(40)}`],
    ["Basic authentication", "Basic dXNlcjpwYXNz"],
    ["two tokens", `Bearer ${"a".repeat(40)} ${"b".repeat(40)}`],
    ["illegal characters", `Bearer ${"a".repeat(30)}"; DROP TABLE users;--`],
    ["an operator-shaped token", `Bearer {"$gt":""}${"a".repeat(30)}`],
    ["5000 characters", `Bearer ${"a".repeat(5000)}`],
    ["a well-formed but unknown token", `Bearer ${"a".repeat(40)}`],
    ["a forged unsigned token", "Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJhZG1pbiJ9."],
  ])("rejects %s", async (_name, header) => {
    let req = request(app).get(target);
    if (header) req = req.set("Authorization", header);
    const res = await req.expect(401);
    expect(res.body.success).toBe(false);
  });

  it("does not accept a valid token from the URL, a cookie or another header", async () => {
    const { token } = await loginAs("ADMIN");
    await request(app).get(`${target}?access_token=${token}`).expect(401);
    await request(app).get(target).set("Cookie", `token=${token}; Authorization=Bearer ${token}`).expect(401);
    await request(app).get(target).set("X-Access-Token", token).expect(401);
    await request(app).get(target).set(bearer(token)).expect(200); // the same token in the right place works
  });
});

describe("hostile requests", () => {
  const contact = (body: string | object, type = "application/json") => request(app).post("/api/v1/contact").set("Content-Type", type).send(body);

  it("answers malformed JSON with a plain 400 and no internals", async () => {
    const res = await contact("{bad json").expect(400);
    expect(res.body.success).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/stack|SyntaxError|node_modules|at Object/i);
  });

  it("refuses oversized bodies", async () => {
    await contact({ message: "x".repeat(150_000) }).expect(413);
  });

  it("survives absurdly deep nesting without a server error", async () => {
    const res = await contact("[".repeat(30_000) + "]".repeat(30_000));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it.each([
    ["a Mongo operator", '{"name":{"$ne":null},"email":"a@b.co","subject":"Hello there","message":"Hello there friend"}'],
    ["__proto__", '{"__proto__":{"isAdmin":true}}'],
    ["constructor.prototype", '{"constructor":{"prototype":{"isAdmin":true}}}'],
    ["a dotted key", '{"a.b":1}'],
  ])("rejects %s in a JSON body", async (_name, raw) => {
    await contact(raw).expect(400);
    expect(({} as Record<string, unknown>).isAdmin).toBeUndefined(); // nothing leaked onto Object.prototype
  });

  it("does not misread a body sent with the wrong content type", async () => {
    const res = await contact(JSON.stringify({ name: "A" }), "text/plain");
    expect([400, 422]).toContain(res.status);
  });

  it("answers an unsupported character set with 415, and a broken URL escape with 400, not 500", async () => {
    const res = await contact("{}", "application/json; charset=utf-7");
    expect(res.status).toBe(415);
    expect(res.body.success).toBe(false);
    await request(app).get("/api/v1/news/%E0%A4%A").expect(400);
  });

  it.each(["..%2f..%2fetc%2fpasswd", "%00", "%2e%2e", "<script>alert(1)</script>", "a".repeat(400), "$ne", "constructor", "__proto__"])(
    "treats the hostile path segment %j as an unknown item",
    async (segment) => {
      const res = await request(app).get(`/api/v1/news/${encodeURI(segment)}`);
      expect([400, 404, 422]).toContain(res.status);
    },
  );

  it("rejects repeated query parameters and over-long search text", async () => {
    await request(app).get("/api/v1/news?limit=5&limit=6").expect(422);
    await request(app).get(`/api/v1/news?search=${"a".repeat(5000)}`).expect(422);
    await request(app).get("/api/v1/news?__proto__[x]=1").expect(422);
  });

  it.each([
    "/news", "/events", "/activities", "/projects", "/notices", "/organization-members", "/history", "/gallery", "/videos", "/donation-campaigns", "/donations/history",
  ])("%s refuses operators, out-of-range paging and unknown parameters", async (path) => {
    for (const query of ["limit[$gt]=0", "page=0", "limit=101", "unknown=1", "sort=$where"]) {
      const res = await request(app).get(`/api/v1${path}?${query}`);
      expect(res.status, `${path}?${query}`).toBe(422);
    }
  });
});

describe("privilege escalation and mass assignment", () => {
  const news = { title: { en: "A headline" }, excerpt: { en: "A short summary of the story." }, content: { en: "The full text of the story." } };

  it.each(["status", "createdBy", "publishedAt", "publishedBy", "updatedAt", "_id", "id"])("a client cannot set the server-controlled field %s", async (field) => {
    const { token } = await loginAs("EDITOR");
    await request(app).post("/api/v1/news").set(bearer(token)).send({ ...news, [field]: field === "status" ? "PUBLISHED" : "x" }).expect(422);
  });

  it("an editor cannot publish, change status, or promote themselves", async () => {
    const editor = await loginAs("EDITOR");
    const created = await request(app).post("/api/v1/news").set(bearer(editor.token)).send(news).expect(201);
    const id = created.body.data.id;
    await request(app).patch(`/api/v1/news/${id}`).set(bearer(editor.token)).send({ status: "PUBLISHED" }).expect(422);
    await request(app).patch(`/api/v1/news/${id}/publish`).set(bearer(editor.token)).expect(403);
    await request(app).patch(`/api/v1/users/${editor.user._id}`).set(bearer(editor.token)).send({ role: "SUPER_ADMIN" }).expect(403);
    await request(app).post("/api/v1/users").set(bearer(editor.token)).send({ email: "x@example.org", name: "Xx Xx", role: "SUPER_ADMIN" }).expect(403);
  });

  it("a deactivated administrator's token stops working at once", async () => {
    const root = await loginAs("SUPER_ADMIN");
    const target = await loginAs("EDITOR");
    await request(app).get("/api/v1/dashboard/overview").set(bearer(target.token)).expect(200);
    await request(app).patch(`/api/v1/users/${target.user._id}/deactivate`).set(bearer(root.token)).expect(200);
    await request(app).get("/api/v1/dashboard/overview").set(bearer(target.token)).expect(403);
  });
});

describe("errors reveal nothing", () => {
  it("unknown routes and methods answer a plain 404", async () => {
    const res = await request(app).get("/api/v1/does-not-exist").expect(404);
    expect(res.body).toMatchObject({ success: false });
    expect(res.body.requestId).toBeTruthy();
    await request(app).put("/api/v1/news/x").expect(404);
    await request(app).get("/admin").expect(404);
  });

  it("an unexpected server failure leaks no secret, connection string or stack", async () => {
    vi.spyOn(Campaign, "find").mockImplementationOnce(() => {
      throw new Error("db password hunter2 at mongodb://admin:hunter2@cluster0.example.net/db");
    });
    const res = await request(app).get("/api/v1/donation-campaigns").expect(500);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/hunter2|mongodb:\/\/|cluster0|stack|node_modules|\bat \w/i);
    expect(res.body).toMatchObject({ success: false, message: "Internal server error" });
  });
});

describe("the audit trail cannot be rewritten", () => {
  it("refuses every update and delete, and any change to a stored entry", async () => {
    await AuditLog.create({ action: "LOGIN_SUCCESS" });
    const entry = (await AuditLog.findOne())!;
    for (const attempt of [
      () => AuditLog.updateOne({}, { $set: { action: "LOGIN_DENIED" } }),
      () => AuditLog.updateMany({}, { $set: { action: "LOGIN_DENIED" } }),
      () => AuditLog.findOneAndUpdate({}, { $set: { action: "LOGIN_DENIED" } }),
      () => AuditLog.replaceOne({}, { action: "LOGIN_DENIED" }),
      () => AuditLog.deleteOne({}),
      () => AuditLog.deleteMany({}),
      () => AuditLog.findOneAndDelete({}),
    ]) await expect(attempt()).rejects.toThrow(/immutable/i);
    entry.set("action", "LOGIN_DENIED");
    await expect(entry.save()).rejects.toThrow(/immutable/i);
    expect(await AuditLog.countDocuments({ action: "LOGIN_SUCCESS" })).toBe(1);
  });
});

/**
 * The route inventory (docs/ROUTES.md) is generated from the source by `npm run security:routes`.
 * These tests hit EVERY documented route on the running app and check the real behaviour matches the documented protection.
 */
describe("every documented route behaves as documented", () => {
  const md = readFileSync(join(process.cwd(), "docs/ROUTES.md"), "utf8");
  const prefixes = [...(/under each of: (.*?)\. Replace/.exec(md)?.[1] ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1] as string);
  const fill = (path: string) =>
    path.replace(":id", OBJECT_ID).replace(":key", OBJECT_ID).replace(":method", "BKASH").replace(":transactionId", `IQ${"0".repeat(20)}`);

  interface Row { method: string; path: string; protectedRoute: boolean; sensitive: boolean }
  const rows: Row[] = [];
  for (const m of md.matchAll(/^\| (GET|POST|PATCH|PUT|DELETE) \| `([^`]+)` \| (.+?) \|$/gm)) {
    const [, method, rawPath, access] = m as unknown as [string, string, string, string];
    if (rawPath.includes("/gateway/")) continue; // payment-gateway callbacks are covered by the donation tests
    const variants = rawPath.includes("{reject|publish|unpublish|archive}")
      ? ["reject", "publish", "unpublish", "archive"].map((a) => rawPath.replace("{reject|publish|unpublish|archive}", a))
      : [rawPath];
    for (const v of variants) {
      for (const path of v.startsWith("/<prefix>") ? prefixes.map((p) => v.replace("/<prefix>", p)) : [v]) {
        rows.push({ method, path: fill(path), protectedRoute: access.startsWith("signed-in"), sensitive: method !== "GET" || path.includes("export") });
      }
    }
  }
  const call = (r: Row, token?: string) => {
    const req = request(app)[r.method.toLowerCase() as "get" | "post" | "patch" | "delete"](`/api/v1${r.path}`);
    return (token ? req.set(bearer(token)) : req).send(r.method === "GET" || r.method === "DELETE" ? undefined : {});
  };

  it("has found the routes (so the sweeps below mean something)", () => {
    expect(prefixes.length).toBeGreaterThanOrEqual(10);
    expect(rows.filter((r) => r.protectedRoute).length).toBeGreaterThan(60);
    expect(rows.filter((r) => !r.protectedRoute).length).toBeGreaterThan(20);
  });

  it("every protected route refuses an anonymous caller with 401", async () => {
    for (const r of rows.filter((x) => x.protectedRoute)) {
      const res = await call(r);
      expect(res.status, `${r.method} ${r.path}`).toBe(401);
    }
  });

  it("every public route lets an anonymous caller through the door (never 401 or 403)", async () => {
    for (const r of rows.filter((x) => !x.protectedRoute && x.path !== "/auth/session")) {
      const res = await call(r);
      expect([401, 403], `${r.method} ${r.path} answered ${res.status}`).not.toContain(res.status);
    }
  });

  it("a read-only VIEWER is refused on every protected route that changes or exports data", async () => {
    const { token } = await loginAs("VIEWER");
    for (const r of rows.filter((x) => x.protectedRoute && x.sensitive && x.path !== "/auth/logout")) {
      const res = await call(r, token);
      expect(res.status, `${r.method} ${r.path}`).toBe(403);
    }
  });
});
