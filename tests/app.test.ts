import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";

const app = createApp();
const ORIGIN = "http://localhost:5173";

describe("health endpoint", () => {
  it("reports degraded (503) when the database is not connected, without leaking infrastructure details", async () => {
    const res = await request(app).get("/api/v1/health").expect(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.database).toBe("down");
    expect(JSON.stringify(res.body)).not.toMatch(/mongodb|127\.0\.0\.1|secret/i);
  });
});

describe("error handling", () => {
  it("returns the standard 404 shape for unknown routes", async () => {
    const res = await request(app).get("/api/v1/nope").expect(404);
    expect(res.body).toMatchObject({ success: false, message: "Resource not found", errors: [] });
  });

  it("returns 400 for malformed JSON", async () => {
    const res = await request(app).post("/api/v1/anything").set("Content-Type", "application/json").send('{"a":').expect(400);
    expect(res.body.message).toBe("Malformed JSON body");
  });

  it("returns 413 for oversized bodies", async () => {
    const res = await request(app).post("/api/v1/anything").send({ blob: "x".repeat(200_000) }).expect(413);
    expect(res.body.success).toBe(false);
  });

  it("rejects NoSQL operators in the body", async () => {
    const res = await request(app).post("/api/v1/anything").send({ email: { $gt: "" } }).expect(400);
    expect(res.body.message).toBe("Invalid request payload");
  });
});

describe("security headers and request ids", () => {
  it("sets Helmet headers and hides x-powered-by", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("generates a request id and honours a safe incoming one", async () => {
    const generated = await request(app).get("/api/v1/health");
    expect(generated.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    const echoed = await request(app).get("/api/v1/health").set("X-Request-Id", "client-req-12345");
    expect(echoed.headers["x-request-id"]).toBe("client-req-12345");
    const replaced = await request(app).get("/api/v1/health").set("X-Request-Id", "bad id <script>");
    expect(replaced.headers["x-request-id"]).not.toContain("script");
  });
});

describe("CORS", () => {
  it("allows the configured frontend origin, without credentials (no cookies are used)", async () => {
    const res = await request(app).get("/api/v1/health").set("Origin", ORIGIN);
    expect(res.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it("refuses other origins", async () => {
    const res = await request(app).get("/api/v1/health").set("Origin", "https://evil.example").expect(403);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(res.body.success).toBe(false);
  });
});
