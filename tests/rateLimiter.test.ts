import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createRateLimiter } from "../src/middlewares/rateLimiter";

describe("createRateLimiter", () => {
  it("returns 429 in the standard error shape once the limit is exceeded", async () => {
    const app = express();
    app.use(createRateLimiter({ windowMs: 60_000, limit: 2 }));
    app.get("/", (_req, res) => void res.json({ ok: true }));

    await request(app).get("/").expect(200);
    await request(app).get("/").expect(200);
    const res = await request(app).get("/").expect(429);
    expect(res.body).toEqual({ success: false, message: "Too many requests. Please try again later.", errors: [] });
  });
});
