import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { seedPdf } from "./helpers/media";
import { resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const DAY = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
});

/** Creates an item and publishes it, returning the public response data. */
async function publish(token: string, path: string, payload: object) {
  const created = await request(app).post(`/api/v1/${path}`).set(bearer(token)).send(payload).expect(201);
  await request(app).patch(`/api/v1/${path}/${created.body.data.id}/publish`).set(bearer(token)).expect(200);
  return created.body.data as { id: string; slug?: string };
}

describe("events", () => {
  const event = (o: object = {}) => ({
    title: { en: "Free eye camp" }, description: { en: "A free eye check-up camp for the community." },
    location: { en: "Community hall" }, startDate: iso(10), ...o,
  });

  it("validates dates", async () => {
    const { token } = await loginAs("ADMIN");
    const post = (o: object) => request(app).post("/api/v1/events").set(bearer(token)).send(event(o));
    await post({ endDate: iso(5) }).expect(422); // ends before it starts
    await post({ registrationDeadline: iso(20) }).expect(422); // deadline after start
    await post({ startDate: "not-a-date" }).expect(422);
    const ok = await post({}).expect(201);
    expect(ok.body.data.endDate).toBe(ok.body.data.startDate); // defaults to a one-day event
  });

  it("re-checks date rules on partial updates", async () => {
    const { token } = await loginAs("ADMIN");
    const created = await request(app).post("/api/v1/events").set(bearer(token)).send(event({ endDate: iso(12) })).expect(201);
    await request(app).patch(`/api/v1/events/${created.body.data.id}`).set(bearer(token)).send({ startDate: iso(30) }).expect(422);
  });

  it("filters by timeframe and shapes the public response like a news item", async () => {
    const { token } = await loginAs("ADMIN");
    await publish(token, "events", event({ title: { en: "Future fair" }, startDate: iso(5), endDate: iso(6) }));
    await publish(token, "events", event({ title: { en: "Happening now" }, startDate: iso(-1), endDate: iso(1) }));
    await publish(token, "events", event({ title: { en: "Past picnic" }, startDate: iso(-10), endDate: iso(-9) }));
    const titles = async (q: string) => (await request(app).get(`/api/v1/events?timeframe=${q}`).expect(200)).body.data.map((e: { title: { en: string } }) => e.title.en);
    expect(await titles("upcoming")).toEqual(["Future fair"]);
    expect(await titles("ongoing")).toEqual(["Happening now"]);
    expect(await titles("completed")).toEqual(["Past picnic"]);
    const one = (await request(app).get("/api/v1/events/future-fair").expect(200)).body.data;
    expect(one).toMatchObject({ category: "event", eventCategory: "other" });
    expect(one.location).toEqual({ en: "Community hall", bn: "Community hall" });
    expect(one.excerpt.en).toContain("free eye check-up");
  });
});

describe("activities", () => {
  const activity = (o: object = {}) => ({
    title: { en: "Winter blanket distribution" }, summary: { en: "Keeping vulnerable people warm in winter." },
    description: { en: "We aim to distribute blankets to people who need them." }, category: "WINTER_CLOTHING", ...o,
  });

  it("maps categories to frontend icons and supports the featured filter", async () => {
    const { token } = await loginAs("ADMIN");
    await publish(token, "activities", activity({ featuredOnHome: true, objectives: { en: ["Collect blankets"] }, expectedImpact: { en: ["Less suffering from cold"] } }));
    await publish(token, "activities", activity({ title: { en: "Food support" }, category: "FOOD_DISTRIBUTION" }));
    const featured = (await request(app).get("/api/v1/activities?featured=true").expect(200)).body.data;
    expect(featured).toHaveLength(1);
    expect(featured[0]).toMatchObject({ icon: "winter", featuredOnHome: true });
    expect(featured[0].objectives.bn).toEqual(["Collect blankets"]);
    expect(featured[0].impact.en).toEqual(["Less suffering from cold"]);
  });

  it("rejects unknown categories and negative beneficiary numbers", async () => {
    const { token } = await loginAs("ADMIN");
    const post = (o: object) => request(app).post("/api/v1/activities").set(bearer(token)).send(activity(o));
    await post({ category: "MAGIC" }).expect(422);
    await post({ beneficiaries: -5 }).expect(422);
  });
});

describe("projects", () => {
  const project = (o: object = {}) => ({ title: { en: "School repair" }, description: { en: "Repairing the village school building." }, targetAmount: 100000, ...o });

  it("never accepts collectedAmount from a client", async () => {
    const { token } = await loginAs("ADMIN");
    const post = (o: object) => request(app).post("/api/v1/projects").set(bearer(token)).send(project(o));
    await post({ collectedAmount: 99999 }).expect(422);
    const created = await post({}).expect(201);
    expect(created.body.data.collectedAmount).toBe(0);
    await request(app).patch(`/api/v1/projects/${created.body.data.id}`).set(bearer(token)).send({ collectedAmount: 5 }).expect(422);
  });

  it("keeps operational status and publication state separate", async () => {
    const { token } = await loginAs("ADMIN");
    const created = await request(app).post("/api/v1/projects").set(bearer(token)).send(project({ status: "ONGOING" })).expect(201);
    expect(created.body.data).toMatchObject({ status: "ONGOING", publishStatus: "DRAFT" });
    expect((await request(app).get("/api/v1/projects?status=ONGOING").expect(200)).body.data).toHaveLength(0); // not published yet
    await request(app).patch(`/api/v1/projects/${created.body.data.id}/publish`).set(bearer(token)).expect(200);
    const pub = (await request(app).get("/api/v1/projects?status=ONGOING").expect(200)).body.data;
    expect(pub).toHaveLength(1);
    expect(pub[0]).toMatchObject({ collectedAmount: 0, fundingPercent: 0, status: "ONGOING" });
    expect(pub[0]).not.toHaveProperty("publishStatus");
    const drafts = await request(app).get("/api/v1/projects/manage?publishStatus=DRAFT").set(bearer(token)).expect(200);
    expect(drafts.body.data).toHaveLength(0);
  });

  it("validates amounts and progress", async () => {
    const { token } = await loginAs("ADMIN");
    const post = (o: object) => request(app).post("/api/v1/projects").set(bearer(token)).send(project(o));
    await post({ targetAmount: -1 }).expect(422);
    await post({ targetAmount: 10.5 }).expect(422);
    await post({ progress: 101 }).expect(422);
    await post({ status: "DONE" }).expect(422);
  });

  it("lets finance admins read but not change projects", async () => {
    const admin = await loginAs("ADMIN");
    const finance = await loginAs("FINANCE_ADMIN");
    const created = await request(app).post("/api/v1/projects").set(bearer(admin.token)).send(project()).expect(201);
    await request(app).get("/api/v1/projects/manage").set(bearer(finance.token)).expect(200);
    await request(app).patch(`/api/v1/projects/${created.body.data.id}`).set(bearer(finance.token)).send({ progress: 50 }).expect(403);
  });
});

describe("notices", () => {
  const notice = (o: object = {}) => ({ title: { en: "Volunteer call" }, description: { en: "We are looking for volunteers." }, category: "VOLUNTEER", ...o });

  it("hides expired notices and lists pinned ones first", async () => {
    const { token } = await loginAs("ADMIN");
    await publish(token, "notices", notice({ title: { en: "Old notice" }, expiryDate: iso(-1) }));
    await publish(token, "notices", notice({ title: { en: "Regular notice" } }));
    await publish(token, "notices", notice({ title: { en: "Pinned notice" }, pinned: true, expiryDate: iso(30) }));
    const list = (await request(app).get("/api/v1/notices").expect(200)).body.data;
    expect(list.map((n: { title: { en: string } }) => n.title.en)).toEqual(["Pinned notice", "Regular notice"]);
    expect(list[0]).toMatchObject({ type: "volunteer", pinned: true, attachment: null });
  });

  it("accepts PDF attachments only from the foundation's storage and exposes just the URL", async () => {
    const { token, user } = await loginAs("ADMIN");
    const post = (attachment: object) => request(app).post("/api/v1/notices").set(bearer(token)).send(notice({ attachment }));
    await post({ url: "https://evil.example/f.pdf", publicId: "f" }).expect(422);
    const pdf = await seedPdf(user._id, "notices/form.pdf");
    const ok = await post(pdf).expect(201);
    await request(app).patch(`/api/v1/notices/${ok.body.data.id}/publish`).set(bearer(token)).expect(200);
    const pub = (await request(app).get(`/api/v1/notices/${ok.body.data.id}`).expect(200)).body.data;
    expect(pub.attachment).toEqual({ url: pdf.url });
  });
});

describe("organization members", () => {
  const member = (o: object = {}) => ({ name: { en: "Test Person" }, designation: "TREASURER", email: "person@example.org", phone: "+8801700000000", ...o });

  it("never exposes email or phone publicly", async () => {
    const { token } = await loginAs("ADMIN");
    const created = await publish(token, "organization-members", member());
    const list = (await request(app).get("/api/v1/organization-members").expect(200)).body.data;
    const one = (await request(app).get(`/api/v1/organization-members/${created.id}`).expect(200)).body.data;
    for (const item of [...list, one]) {
      expect(item).toMatchObject({ role: "treasurer", designation: "TREASURER" });
      expect(JSON.stringify(item)).not.toMatch(/person@example\.org|8801700000000|"email"|"phone"/);
    }
  });

  it("shows private details only to roles with members:read-private", async () => {
    const admin = await loginAs("ADMIN");
    const editor = await loginAs("EDITOR");
    const viewer = await loginAs("VIEWER");
    const created = await publish(admin.token, "organization-members", member());
    const read = async (t: string) => (await request(app).get(`/api/v1/organization-members/manage/${created.id}`).set(bearer(t)).expect(200)).body.data;
    expect(await read(admin.token)).toMatchObject({ email: "person@example.org", phone: "+8801700000000" });
    for (const t of [editor.token, viewer.token]) {
      const data = await read(t);
      expect(data).not.toHaveProperty("email");
      expect(data).not.toHaveProperty("phone");
    }
    const list = (await request(app).get("/api/v1/organization-members/manage").set(bearer(editor.token)).expect(200)).body.data;
    expect(JSON.stringify(list)).not.toContain("person@example.org");
  });

  it("publishes honourable members under the role key the website uses", async () => {
    const { token } = await loginAs("ADMIN");
    await publish(token, "organization-members", member({ designation: "HONOURABLE_MEMBER" }));
    const list = (await request(app).get("/api/v1/organization-members?designation=HONOURABLE_MEMBER").expect(200)).body.data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ role: "honourableMember", designation: "HONOURABLE_MEMBER" });
  });

  it("only accepts https links on the matching social site", async () => {
    const { token } = await loginAs("ADMIN");
    const post = (socialLinks: object) => request(app).post("/api/v1/organization-members").set(bearer(token)).send(member({ socialLinks }));
    await post({ facebook: "javascript:alert(1)" }).expect(422);
    await post({ facebook: "https://facebook.com.evil.example/x" }).expect(422);
    await post({ facebook: "http://facebook.com/x" }).expect(422);
    await post({ linkedin: "https://facebook.com/x" }).expect(422);
    await post({ facebook: "https://www.facebook.com/example" }).expect(201);
  });

  it("orders by displayOrder and validates fields", async () => {
    const { token } = await loginAs("ADMIN");
    await publish(token, "organization-members", member({ name: { en: "Second" }, displayOrder: 20 }));
    await publish(token, "organization-members", member({ name: { en: "First" }, displayOrder: 10 }));
    const names = (await request(app).get("/api/v1/organization-members").expect(200)).body.data.map((m: { name: { en: string } }) => m.name.en);
    expect(names).toEqual(["First", "Second"]);
    const post = (o: object) => request(app).post("/api/v1/organization-members").set(bearer(token)).send(member(o));
    await post({ designation: "KING" }).expect(422);
    await post({ email: "not-an-email" }).expect(422);
    await post({ phone: "abc" }).expect(422);
  });
});

describe("history", () => {
  it("lists milestones in display order, with year optional", async () => {
    const { token } = await loginAs("ADMIN");
    const m = (title: string, o: object) => ({ title: { en: title }, text: { en: "A confirmed milestone description." }, ...o });
    await publish(token, "history", m("Second step", { displayOrder: 20, year: "2020" }));
    await publish(token, "history", m("First step", { displayOrder: 10 }));
    const data = (await request(app).get("/api/v1/history").expect(200)).body.data;
    expect(data.map((h: { title: { en: string } }) => h.title.en)).toEqual(["First step", "Second step"]);
    expect(data[0].year).toBeNull();
    expect(data[1].year).toBe("2020");
  });
});
