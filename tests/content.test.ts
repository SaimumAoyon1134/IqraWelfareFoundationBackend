import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { AuditLog } from "../src/modules/audit/audit.model";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { seedImage } from "./helpers/media";
import { resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const body = (o: object = {}) => ({
  title: { en: "Winter drive launched" },
  excerpt: { en: "A short summary of the drive." },
  content: { en: "First paragraph.\n\nSecond paragraph." },
  ...o,
});
const create = (token: string, o: object = {}) => request(app).post("/api/v1/news").set(bearer(token)).send(body(o));
const act = (token: string, id: string, action: string) => request(app).patch(`/api/v1/news/${id}/${action}`).set(bearer(token));

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
});

describe("creating content", () => {
  it("creates a DRAFT owned by the caller, with a generated slug and default author", async () => {
    const { token, user } = await loginAs("EDITOR");
    const res = await create(token).expect(201);
    expect(res.body.data).toMatchObject({ slug: "winter-drive-launched", status: "DRAFT", category: "NEWS", author: "Test EDITOR", createdBy: String(user._id) });
  });

  it("makes slugs unique and refuses explicit duplicates and reserved words", async () => {
    const { token } = await loginAs("ADMIN");
    await create(token).expect(201);
    expect((await create(token).expect(201)).body.data.slug).toBe("winter-drive-launched-2");
    await create(token, { slug: "winter-drive-launched" }).expect(409);
    await create(token, { slug: "manage" }).expect(422);
  });

  it("never lets a client set server-controlled fields", async () => {
    const { token } = await loginAs("ADMIN");
    for (const field of [{ status: "PUBLISHED" }, { createdBy: "64b7f0f0f0f0f0f0f0f0f0f0" }, { publishedAt: "2020-01-01" }]) {
      await create(token, field).expect(422);
    }
  });

  it("rejects HTML, missing English text, and operator injection", async () => {
    const { token } = await loginAs("ADMIN");
    await create(token, { title: { en: "<script>alert(1)</script>" } }).expect(422);
    await create(token, { content: { en: "Hello <img src=x onerror=alert(1)> world, this is long" } }).expect(422);
    await create(token, { title: { bn: "শুধু বাংলা" } }).expect(422);
    await create(token, { title: { en: { $gt: "" } } }).expect(400);
    await create(token, { title: { en: "Fine title", bn: "" } }).expect(201); // empty Bangla is allowed
  });

  it("only accepts images stored in the foundation's Cloudinary account", async () => {
    const { token, user } = await loginAs("ADMIN");
    await create(token, { featuredImage: { url: "https://evil.example/x.jpg", publicId: "x" } }).expect(422);
    await create(token, { featuredImage: { url: "javascript:alert(1)", publicId: "x" } }).expect(422);
    await create(token, { featuredImage: { url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/other.jpg", publicId: "sample" } }).expect(422); // id not in url
    const own = await seedImage(user._id, "sample");
    await create(token, { featuredImage: own }).expect(201);
  });

  it("requires login and the create permission", async () => {
    await request(app).post("/api/v1/news").send(body()).expect(401);
    const viewer = await loginAs("VIEWER");
    await create(viewer.token).expect(403);
    const finance = await loginAs("FINANCE_ADMIN");
    await create(finance.token).expect(403);
  });
});

describe("public visibility", () => {
  it("shows only published items, and answers 404 (not 403) for drafts", async () => {
    const admin = await loginAs("ADMIN");
    const { body: created } = await create(admin.token).expect(201);
    expect((await request(app).get("/api/v1/news").expect(200)).body.data).toHaveLength(0);
    await request(app).get("/api/v1/news/winter-drive-launched").expect(404);

    await act(admin.token, created.data.id, "publish").expect(200);
    const list = await request(app).get("/api/v1/news").expect(200);
    expect(list.body.data).toHaveLength(1);
    await request(app).get("/api/v1/news/winter-drive-launched").expect(200);
  });

  it("returns a public shape with both languages and no internal fields", async () => {
    const admin = await loginAs("ADMIN");
    const { body: created } = await create(admin.token).expect(201);
    await act(admin.token, created.data.id, "publish").expect(200);
    const item = (await request(app).get("/api/v1/news/winter-drive-launched").expect(200)).body.data;
    expect(item.title).toEqual({ en: "Winter drive launched", bn: "Winter drive launched" }); // Bangla falls back to English
    expect(item.body.en).toEqual(["First paragraph.", "Second paragraph."]);
    expect(item.image).toBeNull();
    for (const hidden of ["status", "createdBy", "updatedBy", "publishedBy", "content"]) expect(item).not.toHaveProperty(hidden);
  });

  it("hides unpublished and archived items again", async () => {
    const admin = await loginAs("ADMIN");
    const { body: created } = await create(admin.token).expect(201);
    const id = created.data.id;
    await act(admin.token, id, "publish").expect(200);
    await act(admin.token, id, "unpublish").expect(200);
    await request(app).get("/api/v1/news/winter-drive-launched").expect(404);
    await act(admin.token, id, "publish").expect(200);
    await act(admin.token, id, "archive").expect(200);
    await request(app).get("/api/v1/news/winter-drive-launched").expect(404);
  });

  it("keeps the first publication date across unpublish and republish", async () => {
    const admin = await loginAs("ADMIN");
    const { body: created } = await create(admin.token).expect(201);
    const first = (await act(admin.token, created.data.id, "publish").expect(200)).body.data.publishedAt;
    await act(admin.token, created.data.id, "unpublish").expect(200);
    const again = (await act(admin.token, created.data.id, "publish").expect(200)).body.data.publishedAt;
    expect(again).toBe(first);
  });
});

describe("admin listing", () => {
  it("requires login and read permission, and includes drafts", async () => {
    const editor = await loginAs("EDITOR");
    await create(editor.token).expect(201);
    await request(app).get("/api/v1/news/manage").expect(401);
    await request(app).get("/api/v1/news/manage").set(bearer(editor.token)).expect(200);
    const viewer = await loginAs("VIEWER");
    const res = await request(app).get("/api/v1/news/manage?status=DRAFT").set(bearer(viewer.token)).expect(200);
    expect(res.body.data).toHaveLength(1);
    const finance = await loginAs("FINANCE_ADMIN");
    await request(app).get("/api/v1/news/manage").set(bearer(finance.token)).expect(403);
  });
});

describe("ownership and workflow", () => {
  it("lets an editor edit only their own drafts", async () => {
    const a = await loginAs("EDITOR", { email: "a@example.org" });
    const b = await loginAs("EDITOR", { email: "b@example.org" });
    const { body: created } = await create(a.token).expect(201);
    const patch = (t: string) => request(app).patch(`/api/v1/news/${created.data.id}`).set(bearer(t)).send({ title: { en: "Updated title" } });
    await patch(b.token).expect(403); // someone else's draft
    expect((await patch(a.token).expect(200)).body.data.title.en).toBe("Updated title");
  });

  it("stops editors from publishing, unpublishing, archiving or deleting", async () => {
    const editor = await loginAs("EDITOR");
    const { body: created } = await create(editor.token).expect(201);
    const id = created.data.id;
    for (const action of ["publish", "unpublish", "archive", "reject"]) await act(editor.token, id, action).expect(403);
    await request(app).delete(`/api/v1/news/${id}`).set(bearer(editor.token)).expect(403);
  });

  it("runs the review flow: submit -> locked -> reject/publish -> only publishers edit live content", async () => {
    const editor = await loginAs("EDITOR");
    const admin = await loginAs("ADMIN");
    const { body: created } = await create(editor.token).expect(201);
    const id = created.data.id;
    const edit = (t: string) => request(app).patch(`/api/v1/news/${id}`).set(bearer(t)).send({ author: "Someone Else" });

    expect((await act(editor.token, id, "submit").expect(200)).body.data.status).toBe("PENDING_REVIEW");
    await edit(editor.token).expect(403); // locked while under review
    expect((await act(admin.token, id, "reject").expect(200)).body.data.status).toBe("DRAFT");
    await edit(editor.token).expect(200); // editable again

    await act(editor.token, id, "submit").expect(200);
    const published = (await act(admin.token, id, "publish").expect(200)).body.data;
    expect(published.status).toBe("PUBLISHED");
    expect(published.publishedAt).toBeTruthy();
    await edit(editor.token).expect(403); // live content: publishers only
    await edit(admin.token).expect(200);
  });

  it("refuses transitions that do not make sense", async () => {
    const admin = await loginAs("ADMIN");
    const { body: created } = await create(admin.token).expect(201);
    const id = created.data.id;
    await act(admin.token, id, "unpublish").expect(409); // a draft cannot be unpublished
    await act(admin.token, id, "publish").expect(200);
    await act(admin.token, id, "publish").expect(409); // already published
    await act(admin.token, id, "submit").expect(409);
  });

  it("deletes for roles that may, and records the lifecycle in the audit log", async () => {
    const admin = await loginAs("ADMIN");
    const { body: created } = await create(admin.token).expect(201);
    const id = created.data.id;
    await act(admin.token, id, "publish").expect(200);
    await request(app).delete(`/api/v1/news/${id}`).set(bearer(admin.token)).expect(200);
    await request(app).get(`/api/v1/news/manage/${id}`).set(bearer(admin.token)).expect(404);
    expect(await AuditLog.countDocuments({ action: "CONTENT_CREATED" })).toBe(1);
    expect(await AuditLog.countDocuments({ action: "CONTENT_STATUS_CHANGED" })).toBe(1);
    expect(await AuditLog.countDocuments({ action: "CONTENT_DELETED" })).toBe(1);
  });

  it("rejects malformed ids", async () => {
    const admin = await loginAs("ADMIN");
    await request(app).patch("/api/v1/news/not-an-id/publish").set(bearer(admin.token)).expect(422);
    await request(app).delete("/api/v1/news/12345").set(bearer(admin.token)).expect(422);
  });
});

describe("listing, searching and sorting", () => {
  async function seed() {
    const admin = await loginAs("ADMIN");
    const make = async (title: string, category: string) => {
      const { body: c } = await create(admin.token, { title: { en: title }, category }).expect(201);
      await act(admin.token, c.data.id, "publish").expect(200);
    };
    await make("Winter blankets distributed", "NEWS");
    await make("Annual meeting notice", "ANNOUNCEMENT");
    await make("Summer camp report", "NEWS");
  }

  it("paginates", async () => {
    await seed();
    const res = await request(app).get("/api/v1/news?limit=2&page=2").expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it("searches, filters by category and sorts by preset", async () => {
    await seed();
    expect((await request(app).get("/api/v1/news?search=winter")).body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/news?category=ANNOUNCEMENT")).body.data).toHaveLength(1);
    const byTitle = await request(app).get("/api/v1/news?sort=title");
    expect(byTitle.body.data.map((n: { title: { en: string } }) => n.title.en)).toEqual(["Annual meeting notice", "Summer camp report", "Winter blankets distributed"]);
  });

  it("treats search text literally and rejects bad parameters", async () => {
    await seed();
    expect((await request(app).get("/api/v1/news").query({ search: ".*" })).body.data).toHaveLength(0);
    await request(app).get("/api/v1/news?limit=1000").expect(422);
    await request(app).get("/api/v1/news?sort=password").expect(422);
    await request(app).get("/api/v1/news?category[$ne]=NEWS").expect(422);
    await request(app).get("/api/v1/news?unknown=1").expect(422);
  });
});
