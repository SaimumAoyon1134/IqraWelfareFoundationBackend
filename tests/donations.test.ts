import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { AuditLog } from "../src/modules/audit/audit.model";
import { Campaign } from "../src/modules/campaigns/campaign.model";
import { Donation } from "../src/modules/donations/donation.model";
import { expireStalePending } from "../src/modules/donations/donation.service";
import { Project } from "../src/modules/projects/project.model";
import { AppError } from "../src/utils/AppError";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { resetIdentityMock } from "./mocks/identity.mock";
import { paid, paymentGateway, resetGatewayMock, setQuery, setValidation } from "./mocks/gateway.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));
vi.mock("../src/services/sslcommerz.service", async () => await import("./mocks/gateway.mock"));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const DAY = 86_400_000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const RESULT = "http://localhost:5173/donations/result";

const body = (o: object = {}) => ({ amount: 500, donorName: "Rahim Uddin", donorEmail: "Rahim@Example.org", donorPhone: "+8801711111111", ...o });
const checkout = (b: object, key?: string) => {
  const r = request(app).post("/api/v1/donations/checkout");
  return (key ? r.set("Idempotency-Key", key) : r).send(b);
};
const callback = (kind: string, b: object) => request(app).post(`/api/v1/donations/gateway/${kind}`).type("form").send(b);
const KEY = (n: number) => `key-${String(n).padStart(20, "0")}`; // 16 to 64 safe characters

async function start(o: object = {}) {
  return (await checkout(body(o)).expect(201)).body.data as { transactionId: string; redirectUrl: string };
}
/** The gateway truly confirms this payment, then the donor's browser comes back. */
async function confirm(tranId: string, amount = 500, kind = "success") {
  const r = paid(tranId, amount);
  setValidation(r.valId as string, r);
  return callback(kind, { tran_id: tranId, val_id: r.valId });
}
async function makeCampaign(token: string, o: object = {}) {
  const payload = { title: { en: "Winter drive" }, description: { en: "Help provide warm clothing." }, targetAmount: 100000, startDate: iso(-1), ...o };
  const created = await request(app).post("/api/v1/donation-campaigns").set(bearer(token)).send(payload).expect(201);
  await request(app).patch(`/api/v1/donation-campaigns/${created.body.data.id}/publish`).set(bearer(token)).expect(200);
  return created.body.data as { id: string };
}
async function makeProject(token: string) {
  const created = await request(app).post("/api/v1/projects").set(bearer(token)).send({ title: { en: "School repair" }, description: { en: "Repairing the village school." }, targetAmount: 100000 }).expect(201);
  await request(app).patch(`/api/v1/projects/${created.body.data.id}/publish`).set(bearer(token)).expect(200);
  return created.body.data.id as string;
}
const donationOf = (tranId: string) => Donation.findOne({ transactionId: tranId }).lean();

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
  resetGatewayMock();
});

describe("campaigns", () => {
  const payload = () => ({ title: { en: "Winter drive" }, description: { en: "Help provide warm clothing." }, targetAmount: 100000, startDate: iso(-1) });
  const post = (token: string, b: object) => request(app).post("/api/v1/donation-campaigns").set(bearer(token)).send(b);

  it("are managed by finance admins only, and totals cannot be set by anyone", async () => {
    for (const role of ["ADMIN", "EDITOR", "VIEWER"] as const) await post((await loginAs(role)).token, payload()).expect(403);
    const finance = await loginAs("FINANCE_ADMIN");
    const created = await post(finance.token, payload()).expect(201);
    expect(created.body.data).toMatchObject({ collectedAmount: 0, donationCount: 0, status: "DRAFT" });
    await post(finance.token, { ...payload(), collectedAmount: 5 }).expect(422);
    await post(finance.token, { ...payload(), donationCount: 5 }).expect(422);
    await post(finance.token, { ...payload(), endDate: iso(-5) }).expect(422);
    await post(finance.token, { ...payload(), projectId: "64b7f0f0f0f0f0f0f0f0f0f0" }).expect(422);
    await request(app).patch(`/api/v1/donation-campaigns/${created.body.data.id}`).set(bearer(finance.token)).send({ collectedAmount: 1 }).expect(422);
  });

  it("show goal, raised and whether they are open, in the shape the frontend uses", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const open = await makeCampaign(finance.token);
    await makeCampaign(finance.token, { title: { en: "Future drive" }, startDate: iso(5) });
    const list = (await request(app).get("/api/v1/donation-campaigns").expect(200)).body.data;
    expect(list).toHaveLength(2);
    const winter = list.find((c: { id: string }) => c.id === open.id);
    expect(winter).toMatchObject({ goal: 100000, raised: 0, fundingPercent: 0, isOpen: true, image: null });
    expect((await request(app).get("/api/v1/donation-campaigns?open=true").expect(200)).body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/donation-campaigns?open=false").expect(200)).body.data).toHaveLength(1);
  });

  it("cannot be deleted once they hold donations, and neither can their project", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const admin = await loginAs("ADMIN");
    const projectId = await makeProject(admin.token);
    const campaign = await makeCampaign(finance.token, { projectId });
    const empty = await makeCampaign(finance.token, { title: { en: "Empty campaign" } });
    await request(app).delete(`/api/v1/donation-campaigns/${empty.id}`).set(bearer(finance.token)).expect(200);

    const { transactionId } = await start({ campaignId: campaign.id });
    await confirm(transactionId);
    await request(app).delete(`/api/v1/donation-campaigns/${campaign.id}`).set(bearer(finance.token)).expect(409);
    await request(app).delete(`/api/v1/projects/${projectId}`).set(bearer(admin.token)).expect(409);
  });
});

describe("starting a payment (checkout)", () => {
  it("creates a PENDING donation and a gateway session, and counts nothing yet", async () => {
    const out = await start();
    expect(out.transactionId).toMatch(/^IQ[a-f0-9]{20}$/);
    expect(out.redirectUrl).toContain("sslcommerz.com");
    const d = await donationOf(out.transactionId);
    expect(d).toMatchObject({ paymentStatus: "PENDING", amount: 500, currency: "BDT", donorEmail: "rahim@example.org", showInPublicHistory: false });
    expect(d?.verifiedAt).toBeUndefined();
    expect(paymentGateway.createSession).toHaveBeenCalledWith({ transactionId: out.transactionId, amount: 500, donor: { name: "Rahim Uddin", email: "rahim@example.org", phone: "+8801711111111" } });
    expect(await AuditLog.countDocuments({ action: "DONATION_CHECKOUT_CREATED" })).toBe(1);
  });

  it("validates strictly and can never be created as already paid", async () => {
    for (const bad of [
      { amount: 9 }, { amount: 10_000_001 }, { amount: 500.5 }, { amount: "500" }, { donorPhone: undefined }, { donorEmail: "nope" }, { donorPhone: "abc" },
      { donorName: "<script>alert(1)</script>" }, { paymentStatus: "VERIFIED" }, { verifiedAt: "2026-01-01" }, { transactionId: "IQ1" }, { currency: "USD" },
    ]) await checkout(body(bad)).expect(422);
    await checkout(body({ amount: { $gt: 1 } })).expect(400);
    expect(await Donation.countDocuments()).toBe(0);
    expect(paymentGateway.createSession).not.toHaveBeenCalled();
  });

  it("links the campaign's project, and refuses closed, unpublished or mismatched targets", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const admin = await loginAs("ADMIN");
    const projectId = await makeProject(admin.token);
    const otherProject = await makeProject(admin.token);
    const campaign = await makeCampaign(finance.token, { projectId });

    const out = await start({ campaignId: campaign.id });
    expect(await donationOf(out.transactionId)).toMatchObject({ campaignId: new mongoose.Types.ObjectId(campaign.id), projectId: new mongoose.Types.ObjectId(projectId) });
    await checkout(body({ campaignId: campaign.id, projectId: otherProject })).expect(422);

    const draft = await request(app).post("/api/v1/donation-campaigns").set(bearer(finance.token)).send({ title: { en: "Draft drive" }, description: { en: "Not published yet." }, targetAmount: 5000, startDate: iso(-1) }).expect(201);
    await checkout(body({ campaignId: draft.body.data.id })).expect(404);
    const ended = await makeCampaign(finance.token, { title: { en: "Ended drive" }, startDate: iso(-10), endDate: iso(-1) });
    await checkout(body({ campaignId: ended.id })).expect(409);
    const future = await makeCampaign(finance.token, { title: { en: "Future drive" }, startDate: iso(5) });
    await checkout(body({ campaignId: future.id })).expect(409);
    await checkout(body({ projectId: "64b7f0f0f0f0f0f0f0f0f0f0" })).expect(404);
  });

  it("is idempotent: the same key and request returns the same payment, a different request is refused", async () => {
    const a = await checkout(body(), KEY(1)).expect(201);
    const b = await checkout(body(), KEY(1)).expect(201);
    expect(b.body.data).toEqual(a.body.data);
    expect(await Donation.countDocuments()).toBe(1);
    expect(paymentGateway.createSession).toHaveBeenCalledTimes(1);
    await checkout(body({ amount: 600 }), KEY(1)).expect(422);
    await checkout(body(), "short").expect(422);
    await checkout(body(), "has spaces and symbols!!").expect(422);

    await confirm(a.body.data.transactionId);
    await checkout(body(), KEY(1)).expect(409); // finished: start a new one with a new key
  });

  it("never creates two payments from simultaneous identical requests", async () => {
    const results = await Promise.all([1, 2, 3].map(() => checkout(body(), KEY(2))));
    expect(results.every((r) => [201, 409].includes(r.status))).toBe(true);
    expect(await Donation.countDocuments()).toBe(1);
    expect(paymentGateway.createSession).toHaveBeenCalledTimes(1);
  });

  it("fails cleanly when the gateway is down or not configured", async () => {
    paymentGateway.createSession.mockRejectedValueOnce(new AppError(502, "The payment service is temporarily unavailable. Please try again."));
    await checkout(body()).expect(502);
    expect(await Donation.findOne().lean()).toMatchObject({ paymentStatus: "FAILED", failureReason: "GATEWAY_UNAVAILABLE" });

    await Donation.collection.deleteMany({});
    paymentGateway.isConfigured.mockReturnValue(false);
    await checkout(body()).expect(503);
    expect(await Donation.countDocuments()).toBe(0);
  });
});

describe("gateway confirmation: the only way a donation is verified", () => {
  it("verifies, and counts the amount in the campaign, the project and the audit trail, together", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const admin = await loginAs("ADMIN");
    const projectId = await makeProject(admin.token);
    const campaign = await makeCampaign(finance.token, { projectId });
    const { transactionId } = await start({ campaignId: campaign.id });
    const r = paid(transactionId, 500);
    setValidation(r.valId as string, r);

    // The browser also sends fields of its own: none of them is believed.
    const res = await callback("success", { tran_id: transactionId, val_id: r.valId, status: "VALID", amount: "999999" }).expect(303);
    expect(res.headers.location).toBe(`${RESULT}?ref=${transactionId}&status=verified`);

    const d = await donationOf(transactionId);
    expect(d).toMatchObject({ paymentStatus: "VERIFIED", transactionReference: "BANK-REF-1", gatewayChannel: "BKASH-BKash", gatewayValId: r.valId, amount: 500 });
    expect(d?.verifiedAt).toBeInstanceOf(Date);
    expect(await Campaign.findById(campaign.id).lean()).toMatchObject({ collectedAmount: 500, donationCount: 1 });
    expect(await Project.findById(projectId).lean()).toMatchObject({ collectedAmount: 500 });
    expect(await AuditLog.countDocuments({ action: "DONATION_VERIFIED" })).toBe(1);
    expect(paymentGateway.validate).toHaveBeenCalledWith(r.valId);
  });

  it("counts a payment once even if the redirect, the notification and retries all arrive together", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const campaign = await makeCampaign(finance.token);
    const { transactionId } = await start({ campaignId: campaign.id });
    await Promise.all(Array.from({ length: 6 }, (_, i) => confirm(transactionId, 500, i % 2 ? "ipn" : "success")));
    await confirm(transactionId, 500, "success");
    expect(await Campaign.findById(campaign.id).lean()).toMatchObject({ collectedAmount: 500, donationCount: 1 });
    expect(await AuditLog.countDocuments({ action: "DONATION_VERIFIED" })).toBe(1);
  });

  it("answers the server-to-server notification with 200", async () => {
    const { transactionId } = await start();
    await confirm(transactionId, 500, "ipn").then((r) => expect(r.status).toBe(200));
    expect((await donationOf(transactionId))?.paymentStatus).toBe("VERIFIED");
  });

  it("ignores a forged success: nothing changes unless the gateway itself confirms", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const campaign = await makeCampaign(finance.token);
    const { transactionId } = await start({ campaignId: campaign.id });
    const res = await callback("success", { tran_id: transactionId, val_id: "FORGED-VAL-ID" }).expect(303);
    expect(res.headers.location).toBe(`${RESULT}?ref=${transactionId}&status=pending`);
    expect((await donationOf(transactionId))?.paymentStatus).toBe("PENDING");
    expect(await Campaign.findById(campaign.id).lean()).toMatchObject({ collectedAmount: 0, donationCount: 0 });
    expect(paymentGateway.validate).toHaveBeenCalledWith("FORGED-VAL-ID");

    setValidation("BAD-VAL", { state: "INVALID" });
    await callback("success", { tran_id: transactionId, val_id: "BAD-VAL" }).expect(303);
    expect((await donationOf(transactionId))?.paymentStatus).toBe("FAILED");
  });

  it.each([
    ["amount", { amount: "5.00" }],
    ["fractional amount", { amount: "500.50" }],
    ["transaction id", { tranId: "IQ0000000000000000other" }],
    ["currency", { currency: "USD" }],
    ["validation id", { valId: undefined }],
  ])("refuses a confirmation with a wrong %s, flags it, and counts nothing", async (_name, override) => {
    const finance = await loginAs("FINANCE_ADMIN");
    const campaign = await makeCampaign(finance.token);
    const { transactionId } = await start({ campaignId: campaign.id });
    setValidation("V1", paid(transactionId, 500, override));
    const res = await callback("success", { tran_id: transactionId, val_id: "V1" }).expect(303);
    expect(res.headers.location).toContain("status=failed");
    expect(await donationOf(transactionId)).toMatchObject({ paymentStatus: "FAILED", failureReason: "GATEWAY_MISMATCH" });
    expect(await Campaign.findById(campaign.id).lean()).toMatchObject({ collectedAmount: 0, donationCount: 0 });
    expect(await AuditLog.countDocuments({ action: "DONATION_GATEWAY_MISMATCH" })).toBe(1);
  });

  it("lets one gateway payment verify only one donation", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const campaign = await makeCampaign(finance.token);
    const a = await start({ campaignId: campaign.id });
    const b = await start({ campaignId: campaign.id });
    setValidation("KEY-A", paid(a.transactionId, 500, { valId: "SAME-VAL" }));
    setValidation("KEY-B", paid(b.transactionId, 500, { valId: "SAME-VAL" }));
    await callback("success", { tran_id: a.transactionId, val_id: "KEY-A" }).expect(303);
    await callback("success", { tran_id: b.transactionId, val_id: "KEY-B" }).expect(303);
    expect((await donationOf(a.transactionId))?.paymentStatus).toBe("VERIFIED");
    expect(await donationOf(b.transactionId)).toMatchObject({ paymentStatus: "FAILED", failureReason: "GATEWAY_MISMATCH" });
    expect(await Campaign.findById(campaign.id).lean()).toMatchObject({ collectedAmount: 500, donationCount: 1 });
  });

  it("cannot be cancelled by a forged 'fail' or 'cancel' call, nor downgraded after payment", async () => {
    const { transactionId } = await start();
    await callback("fail", { tran_id: transactionId }).expect(303); // the gateway says nothing: stays pending
    expect((await donationOf(transactionId))?.paymentStatus).toBe("PENDING");

    await confirm(transactionId);
    setQuery(transactionId, { state: "INVALID" });
    const res = await callback("cancel", { tran_id: transactionId }).expect(303);
    expect(res.headers.location).toContain("status=verified");
    expect((await donationOf(transactionId))?.paymentStatus).toBe("VERIFIED");
  });

  it("records a genuine cancellation, and still accepts a later successful retry", async () => {
    const { transactionId } = await start();
    setQuery(transactionId, { state: "INVALID" });
    await callback("cancel", { tran_id: transactionId }).expect(303);
    expect(await donationOf(transactionId)).toMatchObject({ paymentStatus: "FAILED", failureReason: "CANCELLED" });

    await confirm(transactionId);
    const d = await donationOf(transactionId);
    expect(d?.paymentStatus).toBe("VERIFIED");
    expect(d?.failureReason).toBeUndefined();
  });

  it("handles unknown references and bad input without errors", async () => {
    const res = await callback("success", { tran_id: `IQ${"0".repeat(20)}`, val_id: "x" }).expect(303);
    expect(res.headers.location).toBe(`${RESULT}?status=unknown`);
    await callback("success", {}).expect(422);
  });

  it("is reachable from the gateway's own address, while ordinary calls from other sites are still blocked", async () => {
    await callback("success", { tran_id: "x" }).set("Origin", "https://sandbox.sslcommerz.com").expect(303);
    await request(app).post("/api/v1/donations/checkout").set("Origin", "https://sandbox.sslcommerz.com").send(body()).expect(403);
  });
});

describe("finance administration", () => {
  it("lists donations with donor details for finance roles only, with safe filters", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    await start();
    await start({ donorName: "Karim Hossain", amount: 700 });
    const res = await request(app).get("/api/v1/donations").set(bearer(finance.token)).expect(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0]).toHaveProperty("donorEmail");
    expect(res.body.pagination.total).toBe(2);

    const get = (q: string) => request(app).get(`/api/v1/donations${q}`).set(bearer(finance.token));
    expect((await get("?status=PENDING").expect(200)).body.data).toHaveLength(2);
    expect((await get("?status=VERIFIED").expect(200)).body.data).toHaveLength(0);
    expect((await get("?search=karim").expect(200)).body.data).toHaveLength(1);
    expect((await get("").query({ search: ".*" }).expect(200)).body.data).toHaveLength(0);
    await get("?limit=1000").expect(422);
    await get("?status=NOPE").expect(422);
    await get("?search[$ne]=x").expect(422);

    await request(app).get("/api/v1/donations").expect(401);
    for (const role of ["ADMIN", "EDITOR", "VIEWER"] as const) {
      await request(app).get("/api/v1/donations").set(bearer((await loginAs(role)).token)).expect(403);
    }
    const one = await get(`/${res.body.data[0].id}`).expect(200);
    expect(one.body.data.donorName).toBeTruthy();
    await get("/not-an-id").expect(422);
    await get("/64b7f0f0f0f0f0f0f0f0f0f0").expect(404);
  });

  it("re-checks with the gateway: its answer decides, and the admin cannot force a result", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const campaign = await makeCampaign(finance.token);
    const { transactionId } = await start({ campaignId: campaign.id });
    const id = String((await donationOf(transactionId))?._id);
    const verify = () => request(app).patch(`/api/v1/donations/${id}/verify`).set(bearer(finance.token)).send({ paymentStatus: "VERIFIED", amount: 1 });

    expect((await verify().expect(200)).body.data.paymentStatus).toBe("PENDING"); // the gateway has no evidence of payment
    setQuery(transactionId, paid(transactionId, 500));
    expect((await verify().expect(200)).body.data.paymentStatus).toBe("VERIFIED");
    await verify().expect(200); // again: no double counting
    expect(await Campaign.findById(campaign.id).lean()).toMatchObject({ collectedAmount: 500, donationCount: 1 });
    expect(await AuditLog.findOne({ action: "DONATION_VERIFIED" }).lean()).toMatchObject({ actorEmail: "finance_admin@example.org" });
  });

  it("protects re-verification with permission and a recent sign-in", async () => {
    const { transactionId } = await start();
    const id = String((await donationOf(transactionId))?._id);
    await request(app).patch(`/api/v1/donations/${id}/verify`).set(bearer((await loginAs("ADMIN")).token)).expect(403);
    const stale = await loginAs("FINANCE_ADMIN", { identity: { authTime: Math.floor(Date.now() / 1000) - 3600 } });
    const res = await request(app).patch(`/api/v1/donations/${id}/verify`).set(bearer(stale.token)).expect(401);
    expect(res.body.code).toBe("REAUTH_REQUIRED");
  });

  it("reports totals from verified donations and detects drift between stored totals and the records", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const campaign = await makeCampaign(finance.token);
    const a = await start({ campaignId: campaign.id, amount: 500 });
    const b = await start({ campaignId: campaign.id, amount: 300 });
    await start({ amount: 200 }); // never paid
    await confirm(a.transactionId, 500);
    await confirm(b.transactionId, 300);

    const get = () => request(app).get("/api/v1/donations/reports?groupBy=day").set(bearer(finance.token));
    const report = (await get().expect(200)).body.data;
    expect(report.totals).toEqual({ verifiedAmount: 800, verifiedCount: 2 });
    expect(report.byStatus).toEqual(expect.arrayContaining([{ status: "VERIFIED", count: 2, amount: 800 }, { status: "PENDING", count: 1, amount: 200 }]));
    expect(report.byCampaign).toEqual([{ campaignId: campaign.id, title: "Winter drive", count: 2, amount: 800 }]);
    expect(report.byPeriod).toHaveLength(1);
    expect(report.byPeriod[0]).toMatchObject({ amount: 800, count: 2 });
    expect(report.byPeriod[0].period).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(report.reconciliation).toEqual({ ok: true, drift: [] });

    await Campaign.collection.updateOne({ _id: new mongoose.Types.ObjectId(campaign.id) }, { $set: { collectedAmount: 9999 } }); // someone edits the database by hand
    const drifted = (await get().expect(200)).body.data.reconciliation;
    expect(drifted.ok).toBe(false);
    expect(drifted.drift).toEqual([{ kind: "campaign", id: campaign.id, title: "Winter drive", stored: 9999, computed: 800 }]);

    await request(app).get("/api/v1/donations/reports").set(bearer((await loginAs("ADMIN")).token)).expect(403);
  });

  it("exports verified donations as safe CSV, with permission, a recent sign-in and an audit entry", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const paidOne = await start({ donorName: "=cmd|' /C calc'!A0" });
    await start({ donorName: "Never Paid" });
    await confirm(paidOne.transactionId);

    const res = await request(app).get("/api/v1/donations/export").set(bearer(finance.token)).expect(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toContain("attachment");
    const lines = res.text.replace(/^\uFEFF/, "").trim().split("\r\n");
    expect(lines[0]).toBe("transactionId,verifiedAt,amount,currency,donorName,donorEmail,donorPhone,campaignId,projectId,channel,reference");
    expect(lines).toHaveLength(2); // header + the one verified donation
    expect(res.text).toContain("'=cmd"); // formula neutralised
    expect(res.text).not.toContain("Never Paid");
    expect(await AuditLog.findOne({ action: "DONATION_EXPORTED" }).lean()).toMatchObject({ metadata: { rows: 1 } });

    await request(app).get("/api/v1/donations/export").set(bearer((await loginAs("ADMIN")).token)).expect(403);
    const stale = await loginAs("SUPER_ADMIN", { identity: { authTime: Math.floor(Date.now() / 1000) - 3600 } });
    await request(app).get("/api/v1/donations/export").set(bearer(stale.token)).expect(401);
  });
});

describe("financial records cannot be altered", () => {
  it("refuses changes to amounts, donors and references, and any deletion", async () => {
    const { transactionId } = await start();
    const d = (await Donation.findOne({ transactionId }))!;
    for (const update of [{ $set: { amount: 1 } }, { $inc: { amount: -100 } }, { $set: { donorEmail: "x@example.org" } }, { $unset: { donorName: 1 } }, { $set: { transactionId: "IQ1" } }]) {
      await expect(Donation.updateOne({ _id: d._id }, update)).rejects.toThrow(/cannot be changed/);
    }
    await expect(Donation.findOneAndUpdate({ _id: d._id }, { $set: { amount: 1 } })).rejects.toThrow(/cannot be changed/);
    await expect(Donation.deleteOne({ _id: d._id })).rejects.toThrow(/cannot be deleted/);
    await expect(Donation.deleteMany({})).rejects.toThrow(/cannot be deleted/);
    await expect(d.deleteOne()).rejects.toThrow(/cannot be deleted/);

    d.amount = 1; // assigning to an immutable field is ignored on save
    await d.save();
    expect((await donationOf(transactionId))?.amount).toBe(500);
  });
});

describe("what the public can see", () => {
  it("shows a donor how their payment ended, with no personal data", async () => {
    const { transactionId } = await start();
    const res = await request(app).get(`/api/v1/donations/status/${transactionId}`).expect(200);
    expect(res.body.data).toMatchObject({ transactionId, status: "PENDING", amount: 500, currency: "BDT", campaign: null });
    expect(JSON.stringify(res.body)).not.toMatch(/Rahim|example\.org|1711111111|sslcommerz/i);
    await request(app).get("/api/v1/donations/status/not-a-reference").expect(422);
    await request(app).get(`/api/v1/donations/status/IQ${"0".repeat(20)}`).expect(404);
  });

  it("lists only consenting, verified donors, anonymously", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const campaign = await makeCampaign(finance.token);
    const consenting = await start({ showInPublicHistory: true, campaignId: campaign.id, amount: 500 });
    const private_ = await start({ showInPublicHistory: false, amount: 300, donorName: "Private Person" });
    await start({ showInPublicHistory: true, amount: 200, donorName: "Unpaid Person" });
    await confirm(consenting.transactionId, 500);
    await confirm(private_.transactionId, 300);

    const res = await request(app).get("/api/v1/donations/history").expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ donor: "Anonymous", amount: 500, currency: "BDT", campaign: { id: campaign.id, title: { en: "Winter drive", bn: "Winter drive" } } });
    expect(JSON.stringify(res.body)).not.toMatch(/Rahim|Private|Unpaid|example\.org|IQ[a-f0-9]{20}/);
    expect((await request(app).get(`/api/v1/donations/history?campaignId=${campaign.id}`).expect(200)).body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/donations/history?campaignId=64b7f0f0f0f0f0f0f0f0f0f0").expect(200)).body.data).toHaveLength(0);
  });

  it("publishes totals from verified donations only", async () => {
    const a = await start({ amount: 500 });
    const b = await start({ amount: 300 });
    await start({ amount: 200 });
    await confirm(a.transactionId, 500);
    await confirm(b.transactionId, 300);
    const res = await request(app).get("/api/v1/donations/stats").expect(200);
    expect(res.body.data).toEqual({ totalRaised: 800, donationCount: 2, currency: "BDT" });
    expect(res.headers["cache-control"]).toContain("public");
  });
});

describe("unpaid checkouts", () => {
  it("expire after a day, and a late confirmation from the gateway can still verify them", async () => {
    const old = await start();
    const fresh = await start();
    await Donation.collection.updateOne({ transactionId: old.transactionId }, { $set: { createdAt: new Date(Date.now() - 48 * 3600_000) } });
    expect(await expireStalePending()).toBe(1);
    expect(await donationOf(old.transactionId)).toMatchObject({ paymentStatus: "FAILED", failureReason: "EXPIRED" });
    expect((await donationOf(fresh.transactionId))?.paymentStatus).toBe("PENDING");
    expect(await AuditLog.countDocuments({ action: "DONATIONS_EXPIRED" })).toBe(1);

    await confirm(old.transactionId);
    expect((await donationOf(old.transactionId))?.paymentStatus).toBe("VERIFIED");
  });
});
