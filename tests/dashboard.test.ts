import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { Campaign } from "../src/modules/campaigns/campaign.model";
import { Donation } from "../src/modules/donations/donation.model";
import { GalleryItem } from "../src/modules/gallery/gallery.model";
import { Project } from "../src/modules/projects/project.model";
import { User } from "../src/modules/users/user.model";
import { dhakaDay } from "../src/utils/stats";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const DAY = 86_400_000;
const iso = (d: number) => new Date(Date.now() + d * DAY).toISOString();
const get = (token: string, path: string) => request(app).get(`/api/v1/dashboard/${path}`).set(bearer(token));

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
});

/** Creates through the API; optionally publishes. Returns the admin-view data. */
async function make(token: string, path: string, payload: object, publish = true) {
  const created = await request(app).post(`/api/v1/${path}`).set(bearer(token)).send(payload).expect(201);
  if (publish) await request(app).patch(`/api/v1/${path}/${created.body.data.id}/publish`).set(bearer(token)).expect(200);
  return created.body.data as { id: string };
}
const news = (title: string) => ({ title: { en: title }, excerpt: { en: "A short summary of the story." }, content: { en: "The full text of the story." } });
const event = (title: string, startOffset: number) => ({ title: { en: title }, description: { en: "A community event for everyone." }, location: { en: "Community hall" }, startDate: iso(startOffset), endDate: iso(startOffset + 1) });
const activity = (title: string, o: object = {}) => ({ title: { en: title }, summary: { en: "A short summary of the work." }, description: { en: "A longer description of the work." }, category: "FOOD_DISTRIBUTION", ...o });
const project = (title: string, o: object = {}) => ({ title: { en: title }, description: { en: "A project description here." }, targetAmount: 100000, ...o });

const notice = (title: string, o: object = {}) => ({ title: { en: title }, description: { en: "We are looking for volunteers." }, category: "VOLUNTEER", ...o });

const seedDonation = (o: object = {}) =>
  Donation.create({
    transactionId: `IQ${randomBytes(10).toString("hex")}`, donorName: "Secret Donor", donorEmail: "secret.donor@example.org", donorPhone: "+8801799999999",
    amount: 500, paymentStatus: "VERIFIED", verifiedAt: new Date(), ...o,
  });

describe("access", () => {
  it("requires sign-in for every dashboard endpoint", async () => {
    for (const p of ["overview", "recent-news", "recent-events", "donations-summary", "projects-summary", "activities-summary"]) {
      await request(app).get(`/api/v1/dashboard/${p}`).expect(401);
    }
  });

  const CONTENT = ["activities", "events", "gallery", "news", "notices", "projects", "videos"];
  it.each([
    ["SUPER_ADMIN", CONTENT, true, true],
    ["ADMIN", CONTENT, false, false],
    ["EDITOR", CONTENT, false, false],
    ["VIEWER", CONTENT, false, false],
    ["FINANCE_ADMIN", ["projects"], true, false],
  ] as const)("%s sees only the sections it may read", async (role, content, donations, withActivity) => {
    const { token } = await loginAs(role);
    const data = (await get(token, "overview").expect(200)).body.data;
    expect(Object.keys(data.content).sort()).toEqual([...content].sort());
    expect("donations" in data).toBe(donations);
    expect("recentActivity" in data).toBe(withActivity);
    expect(data.sections).toEqual(expect.arrayContaining(["content", ...(donations ? ["donations"] : []), ...(withActivity ? ["recentActivity"] : [])]));
  });

  it("applies the same permissions to each detail endpoint", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const admin = await loginAs("ADMIN");
    const editor = await loginAs("EDITOR");
    const viewer = await loginAs("VIEWER");

    for (const t of [admin.token, editor.token, viewer.token]) await get(t, "donations-summary").expect(403);
    await get(finance.token, "donations-summary").expect(200);

    for (const t of [finance.token]) {
      await get(t, "recent-news").expect(403);
      await get(t, "recent-events").expect(403);
      await get(t, "activities-summary").expect(403);
    }
    for (const t of [admin.token, editor.token, viewer.token]) {
      await get(t, "recent-news").expect(200);
      await get(t, "recent-events").expect(200);
      await get(t, "activities-summary").expect(200);
    }
    for (const t of [finance.token, admin.token, editor.token, viewer.token]) await get(t, "projects-summary").expect(200);
  });

  it("never allows the dashboard to be cached", async () => {
    const { token } = await loginAs("ADMIN");
    expect((await get(token, "overview").expect(200)).headers["cache-control"]).toBe("no-store");
  });
});

describe("overview counts", () => {
  it("works on an empty system", async () => {
    const { token } = await loginAs("SUPER_ADMIN");
    const data = (await get(token, "overview").expect(200)).body.data;
    expect(data.content.news).toEqual({ published: 0, pendingReview: 0, draft: 0, archived: 0, total: 0 });
    expect(data.donations).toMatchObject({ verifiedAmount: 0, verifiedCount: 0, pendingCount: 0 });
  });

  it("counts published, pending review, draft and upcoming items correctly", async () => {
    const admin = await loginAs("ADMIN");
    const t = admin.token;
    await make(t, "news", news("Published one"));
    await make(t, "news", news("Published two"));
    await make(t, "news", news("Still a draft"), false);
    const pending = await make(t, "news", news("Waiting for review"), false);
    await request(app).patch(`/api/v1/news/${pending.id}/submit`).set(bearer(t)).expect(200);

    await make(t, "events", event("Upcoming event", 5));
    await make(t, "events", event("Past event", -10));
    await make(t, "events", event("Draft event", 8), false);

    await make(t, "activities", activity("Food support"));
    await make(t, "activities", activity("Winter blankets", { category: "WINTER_CLOTHING" }));
    await make(t, "activities", activity("Draft activity"), false);

    await make(t, "projects", project("Ongoing school", { status: "ONGOING" }));
    await make(t, "projects", project("Planned clinic", { status: "PLANNING" }));
    await make(t, "projects", project("Draft project", { status: "ONGOING" }), false);

    const base = { title: { en: "Photo" }, image: { url: "https://res.cloudinary.com/demo-cloud/image/upload/x", publicId: "x" }, category: "RELIEF", createdBy: admin.user._id };
    await GalleryItem.create([{ ...base, status: "PUBLISHED" }, { ...base, status: "PUBLISHED" }, { ...base, status: "DRAFT" }]);
    await make(t, "videos", { videoType: "YOUTUBE", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: { en: "Our work" }, category: "DOCUMENTARY" });
    await make(t, "videos", { videoType: "YOUTUBE", url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", title: { en: "Draft video" }, category: "EVENT" }, false);

    const c = (await get(t, "overview").expect(200)).body.data.content;
    expect(c.news).toEqual({ published: 2, pendingReview: 1, draft: 1, archived: 0, total: 4 });
    expect(c.events).toMatchObject({ published: 2, draft: 1, upcoming: 1, total: 3 });
    expect(c.activities).toMatchObject({ published: 2, draft: 1, total: 3 });
    expect(c.projects).toMatchObject({ published: 2, draft: 1, ongoing: 1, total: 3 }); // draft ongoing project is not counted as ongoing
    expect(c.gallery).toMatchObject({ published: 2, draft: 1, total: 3 });
    expect(c.videos).toMatchObject({ published: 1, draft: 1, total: 2 });
  });

  it("counts money from VERIFIED donations only", async () => {
    await seedDonation({ amount: 500 });
    await seedDonation({ amount: 300 });
    await seedDonation({ amount: 1000, verifiedAt: new Date(Date.now() - 40 * DAY) });
    await seedDonation({ amount: 200, paymentStatus: "PENDING", verifiedAt: undefined });
    await seedDonation({ amount: 100, paymentStatus: "FAILED", verifiedAt: undefined });
    const { token } = await loginAs("FINANCE_ADMIN");
    const d = (await get(token, "overview").expect(200)).body.data.donations;
    expect(d).toEqual({ verifiedAmount: 1800, verifiedCount: 3, last30Days: { amount: 800, count: 2 }, pendingCount: 1, currency: "BDT" });
  });

  it("shows recent administrative activity to SUPER_ADMIN only", async () => {
    const root = await loginAs("SUPER_ADMIN");
    await make((await loginAs("ADMIN")).token, "news", news("Something happened"));
    const data = (await get(root.token, "overview").expect(200)).body.data;
    expect(data.recentActivity.length).toBeGreaterThan(0);
    expect(data.recentActivity.length).toBeLessThanOrEqual(10);
    expect(data.recentActivity[0]).toHaveProperty("action");
  });
});

describe("donations summary (finance)", () => {
  it("compares the last 30 days with the 30 before, fills every day, and lists open problems", async () => {
    await seedDonation({ amount: 500 });
    await seedDonation({ amount: 300 });
    await seedDonation({ amount: 1000, verifiedAt: new Date(Date.now() - 40 * DAY) });
    const stale = await seedDonation({ amount: 200, paymentStatus: "PENDING", verifiedAt: undefined });
    await Donation.collection.updateOne({ _id: stale._id }, { $set: { createdAt: new Date(Date.now() - 2 * DAY) } });
    await seedDonation({ amount: 100, paymentStatus: "FAILED", verifiedAt: undefined });

    const { token } = await loginAs("FINANCE_ADMIN");
    const d = (await get(token, "donations-summary").expect(200)).body.data;
    expect(d.verified).toEqual({ amount: 1800, count: 3, average: 600 });
    expect(d.last30Days).toEqual({ amount: 800, count: 2 });
    expect(d.previous30Days).toEqual({ amount: 1000, count: 1 });
    expect(d.trendPercent).toBe(-20);
    expect(d.pending).toEqual({ count: 1, amount: 200, olderThan24h: 1 });
    expect(d.failedLast30Days).toBe(1);

    expect(d.timeline).toHaveLength(30);
    expect(d.timeline[29].date).toBe(dhakaDay(new Date()));
    expect(d.timeline.reduce((sum: number, day: { amount: number }) => sum + day.amount, 0)).toBe(800);
    expect(d.timeline.some((day: { amount: number }) => day.amount === 0)).toBe(true);
    expect(JSON.stringify(d)).not.toMatch(/Secret Donor|secret\.donor|8801799999999/); // no personal data in a summary
  });

  it("ranks campaigns and reports whether stored totals match the records", async () => {
    const finance = await loginAs("FINANCE_ADMIN");
    const campaign = await make(finance.token, "donation-campaigns", { title: { en: "Winter drive" }, description: { en: "Help provide warm clothing." }, targetAmount: 100000, startDate: iso(-1) });
    await seedDonation({ amount: 500, campaignId: campaign.id });

    let d = (await get(finance.token, "donations-summary").expect(200)).body.data;
    expect(d.reconciliation).toEqual({ ok: false, driftCount: 1 }); // the campaign's stored total was never updated: flagged
    expect(d.topCampaigns).toEqual([{ campaignId: campaign.id, title: { en: "Winter drive", bn: "Winter drive" }, amount: 500, count: 1 }]);

    await Campaign.updateOne({ _id: campaign.id }, { $set: { collectedAmount: 500, donationCount: 1 } });
    d = (await get(finance.token, "donations-summary").expect(200)).body.data;
    expect(d.reconciliation).toEqual({ ok: true, driftCount: 0 });
  });

  it("handles a system with no donations", async () => {
    const { token } = await loginAs("FINANCE_ADMIN");
    const d = (await get(token, "donations-summary").expect(200)).body.data;
    expect(d.verified).toEqual({ amount: 0, count: 0, average: 0 });
    expect(d.trendPercent).toBeNull();
    expect(d.topCampaigns).toEqual([]);
    expect(d.timeline).toHaveLength(30);
  });
});

describe("projects and activities summaries", () => {
  it("summarises projects: status mix, funding, and the ongoing ones", async () => {
    const admin = await loginAs("ADMIN");
    const a = await make(admin.token, "projects", project("Ongoing school", { status: "ONGOING", progress: 40, beneficiaries: 120 }));
    await make(admin.token, "projects", project("Done clinic", { status: "COMPLETED", targetAmount: 50000 }));
    await make(admin.token, "projects", project("Not public yet"), false);
    await Project.updateOne({ _id: a.id }, { $set: { collectedAmount: 25000 } });

    const s = (await get(admin.token, "projects-summary").expect(200)).body.data;
    expect(s.byStatus).toEqual(expect.arrayContaining([{ status: "ONGOING", count: 1 }, { status: "COMPLETED", count: 1 }]));
    expect(s.totals).toEqual({ targetAmount: 150000, collectedAmount: 25000, beneficiaries: 120 });
    expect(s.unpublished).toBe(1);
    expect(s.ongoing).toHaveLength(1);
    expect(s.ongoing[0]).toMatchObject({ progress: 40, collectedAmount: 25000, targetAmount: 100000, fundingPercent: 25 });
  });

  it("summarises activities, counting only verified beneficiary figures of published ones", async () => {
    const admin = await loginAs("ADMIN");
    await make(admin.token, "activities", activity("Food one", { beneficiaries: 100, featuredOnHome: true }));
    await make(admin.token, "activities", activity("Winter one", { category: "WINTER_CLOTHING", beneficiaries: 50 }));
    await make(admin.token, "activities", activity("Draft big", { beneficiaries: 999 }), false);

    const s = (await get(admin.token, "activities-summary").expect(200)).body.data;
    expect(s).toMatchObject({ published: 2, draft: 1, featuredOnHome: 1, beneficiariesTotal: 150 });
    expect(s.byCategory).toEqual(expect.arrayContaining([{ category: "FOOD_DISTRIBUTION", count: 1 }, { category: "WINTER_CLOTHING", count: 1 }]));
    expect(s.recent).toHaveLength(2);
  });
});

describe("recent news and events", () => {
  it("lists the most recently changed first, includes drafts, and limits the count", async () => {
    const admin = await loginAs("ADMIN");
    const first = await make(admin.token, "news", news("First story"), false);
    await make(admin.token, "news", news("Second story"), false);
    await make(admin.token, "news", news("Third story"), false);
    await request(app).patch(`/api/v1/news/${first.id}`).set(bearer(admin.token)).send({ author: "Someone Else" }).expect(200); // bumps "First" to most recent

    const res = (await get(admin.token, "recent-news?limit=2").expect(200)).body.data;
    expect(res).toHaveLength(2);
    expect(res[0].title.en).toBe("First story");
    expect(res[0]).toMatchObject({ status: "DRAFT", category: "news" });
    expect((await get(admin.token, "recent-news").expect(200)).body.data).toHaveLength(3);

    await make(admin.token, "events", event("An event", 3), false);
    expect((await get(admin.token, "recent-events").expect(200)).body.data[0]).toMatchObject({ status: "DRAFT", category: "other" });
  });

  it("validates the limit and rejects unknown parameters", async () => {
    const { token } = await loginAs("ADMIN");
    for (const q of ["limit=0", "limit=21", "limit=abc", "limit=1.5", "foo=1", "limit[$ne]=1"]) await get(token, `recent-news?${q}`).expect(422);
  });
});

describe("public impact figures", () => {
  it("is public, built only from published records, and never invents numbers", async () => {
    const admin = await loginAs("ADMIN");
    await make(admin.token, "activities", activity("Food one", { beneficiaries: 100 }));
    await make(admin.token, "activities", activity("Winter one", { category: "WINTER_CLOTHING", beneficiaries: 50 }));
    await make(admin.token, "activities", activity("No figure yet"));
    await make(admin.token, "activities", activity("Draft big", { beneficiaries: 999 }), false);
    await make(admin.token, "projects", project("Public one"));
    await make(admin.token, "projects", project("Public two"));
    await make(admin.token, "projects", project("Draft three"), false);
    const base = { description: { en: "x" }, startDate: new Date(), createdBy: admin.user._id };
    await Campaign.create([
      { ...base, slug: "reached", title: { en: "Reached" }, targetAmount: 1000, collectedAmount: 1000, status: "PUBLISHED" },
      { ...base, slug: "short", title: { en: "Short" }, targetAmount: 1000, collectedAmount: 500, status: "PUBLISHED" },
      { ...base, slug: "draft-reached", title: { en: "Draft reached" }, targetAmount: 1000, collectedAmount: 1000, status: "DRAFT" },
    ]);
    await seedDonation({ amount: 500 });
    await seedDonation({ amount: 300 });
    await seedDonation({ amount: 200, paymentStatus: "PENDING", verifiedAt: undefined });

    const res = await request(app).get("/api/v1/impact").expect(200); // no sign-in
    expect(res.body.data).toEqual({
      verified: true,
      stats: [{ key: "peopleHelped", value: 150 }, { key: "projects", value: 2 }, { key: "campaigns", value: 1 }],
      totals: { raised: 800, donations: 2, currency: "BDT" },
    });
    expect(res.body.data.stats.map((s: { key: string }) => s.key)).not.toContain("volunteers"); // no data source: not reported
    expect(res.headers["cache-control"]).toContain("public");
    expect(JSON.stringify(res.body)).not.toMatch(/Secret Donor|secret\.donor/);
  });

  it("reports zeros, not made-up figures, when there is no data", async () => {
    const res = await request(app).get("/api/v1/impact").expect(200);
    expect(res.body.data.stats).toEqual([{ key: "peopleHelped", value: 0 }, { key: "projects", value: 0 }, { key: "campaigns", value: 0 }]);
    expect(res.body.data.totals).toEqual({ raised: 0, donations: 0, currency: "BDT" });
  });
});

describe("administrators count", () => {
  it("is part of the overview for roles that manage users, and nobody else", async () => {
    const root = await loginAs("SUPER_ADMIN");
    const editor = await loginAs("EDITOR");
    await loginAs("VIEWER");
    await User.updateOne({ _id: editor.user._id }, { $set: { isActive: false } });

    const data = (await get(root.token, "overview").expect(200)).body.data;
    expect(data.administrators).toEqual({
      total: 3, active: 2, inactive: 1,
      byRole: expect.arrayContaining([{ role: "SUPER_ADMIN", count: 1 }, { role: "EDITOR", count: 1 }, { role: "VIEWER", count: 1 }]),
    });
    expect(data.sections).toContain("administrators");
    for (const role of ["ADMIN", "FINANCE_ADMIN"] as const) {
      const other = (await get((await loginAs(role)).token, "overview").expect(200)).body.data;
      expect("administrators" in other).toBe(false);
    }
  });
});

describe("pending approvals", () => {
  async function seedPending() {
    const admin = await loginAs("ADMIN");
    const editor = await loginAs("EDITOR");
    const submit = (token: string, path: string, id: string) => request(app).patch(`/api/v1/${path}/${id}/submit`).set(bearer(token)).expect(200);
    const editorNews = await make(editor.token, "news", news("Editor story"), false);
    await submit(editor.token, "news", editorNews.id);
    const adminNews = await make(admin.token, "news", news("Admin story"), false);
    await submit(admin.token, "news", adminNews.id);
    const ev = await make(admin.token, "events", event("Health camp", 5), false);
    await submit(admin.token, "events", ev.id);
    const no = await make(admin.token, "notices", notice("Volunteer call"), false);
    await submit(admin.token, "notices", no.id);
    const pr = await make(admin.token, "projects", project("School repair"), false);
    await submit(admin.token, "projects", pr.id);
    await make(admin.token, "activities", activity("Never submitted"), false); // a draft is not waiting for anyone
    await make(admin.token, "news", news("Already public")); // neither is published content
    return { admin, editor };
  }

  it("lists everything waiting for review, newest first, with counts per type", async () => {
    const { admin, editor } = await seedPending();
    const d = (await get(admin.token, "pending-approvals").expect(200)).body.data;
    expect(d.total).toBe(5);
    expect(d.counts).toEqual({ news: 2, events: 1, notices: 1, projects: 1 });
    expect(d.items).toHaveLength(5);
    expect(d.items[0]).toMatchObject({ resource: "projects", canApprove: true }); // submitted last
    for (const item of d.items) {
      expect(item).toMatchObject({ id: expect.any(String), title: { en: expect.any(String), bn: expect.any(String) } });
      expect(new Date(item.updatedAt).getTime()).not.toBeNaN();
    }
    const editorStory = d.items.find((i: { title: { en: string } }) => i.title.en === "Editor story");
    expect(editorStory.submittedBy).toBe(editor.user.name);
    expect(JSON.stringify(d)).not.toMatch(/Never submitted|Already public/);
  });

  it("limits the list but still reports the true total", async () => {
    const { admin } = await seedPending();
    const d = (await get(admin.token, "pending-approvals?limit=2").expect(200)).body.data;
    expect(d.items).toHaveLength(2);
    expect(d.total).toBe(5);
    for (const q of ["limit=0", "limit=21", "limit=abc", "foo=1"]) await get(admin.token, `pending-approvals?${q}`).expect(422);
  });

  it("shows each role only what it may read, and says whether it may approve", async () => {
    const { editor } = await seedPending();
    const asEditor = (await get(editor.token, "pending-approvals").expect(200)).body.data;
    expect(asEditor.total).toBe(5);
    expect(asEditor.items.every((i: { canApprove: boolean }) => i.canApprove === false)).toBe(true); // editors cannot publish

    const finance = await loginAs("FINANCE_ADMIN");
    const asFinance = (await get(finance.token, "pending-approvals").expect(200)).body.data;
    expect(asFinance.counts).toEqual({ projects: 1 }); // finance reads projects, not news, events or notices
    expect(asFinance.items.every((i: { resource: string; canApprove: boolean }) => i.resource === "projects" && i.canApprove === false)).toBe(true);
  });

  it("is empty when nothing is waiting", async () => {
    const { token } = await loginAs("ADMIN");
    expect((await get(token, "pending-approvals").expect(200)).body.data).toEqual({ total: 0, counts: {}, items: [] });
  });
});

describe("recent notices", () => {
  it("lists the most recently changed first, drafts included", async () => {
    const admin = await loginAs("ADMIN");
    const first = await make(admin.token, "notices", notice("First notice"), false);
    await make(admin.token, "notices", notice("Second notice"), false);
    await make(admin.token, "notices", notice("Third notice"), false);
    await request(app).patch(`/api/v1/notices/${first.id}`).set(bearer(admin.token)).send({ pinned: true }).expect(200); // bumps "First"

    const res = (await get(admin.token, "recent-notices?limit=2").expect(200)).body.data;
    expect(res).toHaveLength(2);
    expect(res[0].title.en).toBe("First notice");
    expect(res[0]).toMatchObject({ status: "DRAFT", category: "volunteer", pinned: true });
    expect((await get(admin.token, "recent-notices").expect(200)).body.data).toHaveLength(3);
  });

  it("follows notice permissions and validates the limit", async () => {
    await get((await loginAs("FINANCE_ADMIN")).token, "recent-notices").expect(403);
    const editor = await loginAs("EDITOR");
    await get(editor.token, "recent-notices").expect(200);
    for (const q of ["limit=0", "limit=21", "limit[$ne]=1"]) await get(editor.token, `recent-notices?${q}`).expect(422);
  });
});
