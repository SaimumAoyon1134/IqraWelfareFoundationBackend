import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { AuditLog } from "../src/modules/audit/audit.model";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const NUMBER = "01712345678";
const details = (value = NUMBER) => [{ label: { en: "bKash number", bn: "বিকাশ নম্বর" }, value }];
const publicMethods = async () => (await request(app).get("/api/v1/donation-methods").expect(200)).body.data;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
});

describe("who may manage payment channels", () => {
  it("allows FINANCE_ADMIN and SUPER_ADMIN only", async () => {
    await request(app).get("/api/v1/payment-channels").expect(401);
    for (const role of ["ADMIN", "EDITOR", "VIEWER"] as const) {
      const { token } = await loginAs(role);
      await request(app).get("/api/v1/payment-channels").set(bearer(token)).expect(403);
      await request(app).post("/api/v1/payment-channels").set(bearer(token)).send({ method: "BKASH", details: details() }).expect(403);
    }
    const finance = await loginAs("FINANCE_ADMIN");
    await request(app).get("/api/v1/payment-channels").set(bearer(finance.token)).expect(200);
  });

  it("demands a recent sign-in for changes", async () => {
    const stale = Math.floor(Date.now() / 1000) - 3600;
    const { token } = await loginAs("FINANCE_ADMIN", { identity: { authTime: stale } });
    const res = await request(app).post("/api/v1/payment-channels").set(bearer(token)).send({ method: "BKASH", details: details() }).expect(401);
    expect(res.body.code).toBe("REAUTH_REQUIRED");
  });

  it("validates input", async () => {
    const { token } = await loginAs("FINANCE_ADMIN");
    const post = (o: object) => request(app).post("/api/v1/payment-channels").set(bearer(token)).send(o);
    await post({ method: "PAYPAL", details: details() }).expect(422);
    await post({ method: "BKASH", details: [] }).expect(422);
    await post({ method: "BKASH", details: details("<b>0171</b>") }).expect(422);
    await post({ method: "BKASH", details: details(), verified: true }).expect(422); // cannot self-verify on create
  });
});

describe("the verification lifecycle", () => {
  it("hides unverified channels, requires a DIFFERENT admin to verify, then publishes", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const superAdmin = await loginAs("SUPER_ADMIN");

    const created = await request(app).post("/api/v1/payment-channels").set(bearer(finance.token)).send({ method: "BKASH", details: details() }).expect(201);
    expect(created.body.data.verified).toBe(false);
    expect(await publicMethods()).toEqual([]); // not public yet

    const self = await request(app).patch("/api/v1/payment-channels/BKASH/verify").set(bearer(finance.token)).expect(403);
    expect(self.body.code).toBe("FOUR_EYES_REQUIRED");
    expect(await publicMethods()).toEqual([]);

    await request(app).patch("/api/v1/payment-channels/BKASH/verify").set(bearer(superAdmin.token)).expect(200);
    const methods = await publicMethods();
    expect(methods).toEqual([{ id: "bkash", verified: true, details: [{ label: { en: "bKash number", bn: "বিকাশ নম্বর" }, value: NUMBER }] }]);
  });

  it("falls back to English labels when Bangla is missing", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const superAdmin = await loginAs("SUPER_ADMIN");
    await request(app).post("/api/v1/payment-channels").set(bearer(finance.token)).send({ method: "BANK_TRANSFER", details: [{ label: { en: "Account number" }, value: "1234567890" }] }).expect(201);
    await request(app).patch("/api/v1/payment-channels/BANK_TRANSFER/verify").set(bearer(superAdmin.token)).expect(200);
    expect((await publicMethods())[0]).toMatchObject({ id: "bank", details: [{ label: { en: "Account number", bn: "Account number" } }] });
  });

  it("withdraws verification whenever the details change", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const superAdmin = await loginAs("SUPER_ADMIN");
    await request(app).post("/api/v1/payment-channels").set(bearer(finance.token)).send({ method: "NAGAD", details: details() }).expect(201);
    await request(app).patch("/api/v1/payment-channels/NAGAD/verify").set(bearer(superAdmin.token)).expect(200);
    expect(await publicMethods()).toHaveLength(1);

    // An attacker (or a mistake) swaps the number: it vanishes from the public site immediately.
    const edited = await request(app).patch("/api/v1/payment-channels/NAGAD").set(bearer(finance.token)).send({ details: details("01999999999") }).expect(200);
    expect(edited.body.data.verified).toBe(false);
    expect(await publicMethods()).toEqual([]);

    // The editor cannot re-verify their own change; the other admin can.
    await request(app).patch("/api/v1/payment-channels/NAGAD/verify").set(bearer(finance.token)).expect(403);
    await request(app).patch("/api/v1/payment-channels/NAGAD/verify").set(bearer(superAdmin.token)).expect(200);
    expect((await publicMethods())[0].details[0].value).toBe("01999999999");
  });

  it("can be hidden again, and rejects duplicates", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const superAdmin = await loginAs("SUPER_ADMIN");
    await request(app).post("/api/v1/payment-channels").set(bearer(finance.token)).send({ method: "BKASH", details: details() }).expect(201);
    await request(app).post("/api/v1/payment-channels").set(bearer(finance.token)).send({ method: "BKASH", details: details() }).expect(409);
    await request(app).patch("/api/v1/payment-channels/BKASH/verify").set(bearer(superAdmin.token)).expect(200);
    await request(app).patch("/api/v1/payment-channels/BKASH/unverify").set(bearer(finance.token)).expect(200);
    expect(await publicMethods()).toEqual([]);
    await request(app).get("/api/v1/payment-channels/NAGAD").set(bearer(finance.token)).expect(404);
  });
});

describe("audit trail", () => {
  it("records every change with masked values only", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const superAdmin = await loginAs("SUPER_ADMIN");
    await request(app).post("/api/v1/payment-channels").set(bearer(finance.token)).send({ method: "BKASH", details: details() }).expect(201);
    await request(app).patch("/api/v1/payment-channels/BKASH").set(bearer(finance.token)).send({ details: details("01888885678") }).expect(200);
    await request(app).patch("/api/v1/payment-channels/BKASH/verify").set(bearer(superAdmin.token)).expect(200);

    const logs = await AuditLog.find({ targetType: "PaymentChannel" }).sort({ createdAt: 1 });
    expect(logs.map((l) => l.action)).toEqual(["PAYMENT_CHANNEL_CREATED", "PAYMENT_CHANNEL_UPDATED", "PAYMENT_CHANNEL_VERIFIED"]);
    expect(logs[1]?.metadata).toMatchObject({ from: "****5678", to: "****5678", wasVerified: false });
    const everything = JSON.stringify(logs.map((l) => l.toObject()));
    expect(everything).not.toContain(NUMBER);
    expect(everything).not.toContain("01888885678");
  });
});
