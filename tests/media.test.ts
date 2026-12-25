import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { MediaAsset } from "../src/modules/media/media.model";
import { cleanupOrphans } from "../src/modules/media/media.service";
import { imageUrl } from "../src/utils/mediaUrls";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { EXE, HTML, JPEG, PDF, PNG, SVG, WEBP } from "./helpers/files";
import { seedImage } from "./helpers/media";
import { resetIdentityMock } from "./mocks/identity.mock";
import { mediaStorage, resetStorageMock } from "./mocks/storage.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));
vi.mock("../src/services/cloudinary.service", async () => await import("./mocks/storage.mock"));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const upload = (token: string, buf: Buffer, o: { field?: string; filename?: string; type?: string; path?: string } = {}) =>
  request(app)
    .post(`/api/v1/media/${o.path ?? "images"}`)
    .set(bearer(token))
    .attach(o.field ?? "file", buf, { filename: o.filename ?? "photo.jpg", contentType: o.type ?? "image/jpeg" });
const news = (token: string, o: object = {}) =>
  request(app).post("/api/v1/news").set(bearer(token)).send({ title: { en: "Winter drive launched" }, excerpt: { en: "A short summary of the drive." }, content: { en: "First paragraph of the article." }, ...o });

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
  resetStorageMock();
});

describe("image upload", () => {
  it("stores a JPEG, records who uploaded it, and returns a reference", async () => {
    const { token, user } = await loginAs("EDITOR");
    const res = await upload(token, JPEG).expect(201);
    expect(res.body.data).toMatchObject({ width: 1200, height: 800 });
    expect(res.body.data.url).toMatch(/^https:\/\/res\.cloudinary\.com\/demo-cloud\/image\/upload\/f_auto,q_auto\/iqra\/images\/[a-f0-9]{32}$/);
    const asset = await MediaAsset.findOne({ publicId: res.body.data.publicId });
    expect(asset).toMatchObject({ kind: "image", state: "READY" });
    expect(String(asset!.uploadedBy)).toBe(String(user._id));
    expect(asset!.attachedTo ?? null).toBeNull();
    expect(mediaStorage.uploadBuffer).toHaveBeenCalledWith(expect.any(Buffer), { kind: "image", publicId: res.body.data.publicId });
  });

  it("accepts PNG and WebP too", async () => {
    const { token } = await loginAs("ADMIN");
    await upload(token, PNG, { filename: "a.png", type: "image/png" }).expect(201);
    await upload(token, WEBP, { filename: "a.webp", type: "image/webp" }).expect(201);
  });

  it("never uses the client's filename (no path traversal into storage)", async () => {
    const { token } = await loginAs("ADMIN");
    const res = await upload(token, JPEG, { filename: "../../etc/passwd.jpg" }).expect(201);
    expect(res.body.data.publicId).toMatch(/^iqra\/images\/[a-f0-9]{32}$/);
  });

  it.each([
    ["a program disguised as a JPEG", EXE, "image/jpeg"],
    ["HTML disguised as a JPEG", HTML, "image/jpeg"],
    ["a PNG declared as JPEG", PNG, "image/jpeg"],
    ["a PDF sent to the image endpoint", PDF, "application/pdf"],
    ["an SVG (can carry script)", SVG, "image/svg+xml"],
  ])("refuses %s with 415 and stores nothing", async (_name, buf, type) => {
    const { token } = await loginAs("ADMIN");
    await upload(token, buf, { type }).expect(415);
    expect(mediaStorage.uploadBuffer).not.toHaveBeenCalled();
    expect(await MediaAsset.countDocuments()).toBe(0);
  });

  it("refuses oversized images (413) and bad requests (400)", async () => {
    const { token } = await loginAs("ADMIN");
    await upload(token, Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)])).expect(413);
    await request(app).post("/api/v1/media/images").set(bearer(token)).expect(400); // no file
    await upload(token, JPEG, { field: "photo" }).expect(400); // wrong field name
    expect(mediaStorage.uploadBuffer).not.toHaveBeenCalled();
  });

  it("requires sign-in and the media:upload permission", async () => {
    await request(app).post("/api/v1/media/images").attach("file", JPEG, { filename: "a.jpg", contentType: "image/jpeg" }).expect(401);
    for (const role of ["VIEWER", "FINANCE_ADMIN"] as const) {
      const { token } = await loginAs(role);
      await upload(token, JPEG).expect(403);
    }
    expect(mediaStorage.uploadBuffer).not.toHaveBeenCalled();
  });

  it("stores PDFs as raw documents, and only PDFs", async () => {
    const { token } = await loginAs("EDITOR");
    const ok = await upload(token, PDF, { path: "documents", filename: "form.pdf", type: "application/pdf" }).expect(201);
    expect(ok.body.data.url).toMatch(/^https:\/\/res\.cloudinary\.com\/demo-cloud\/raw\/upload\/iqra\/documents\/[a-f0-9]{32}\.pdf$/);
    expect(await MediaAsset.findOne({ publicId: ok.body.data.publicId })).toMatchObject({ kind: "raw", format: "pdf" });
    await upload(token, JPEG, { path: "documents" }).expect(415);
  });
});

describe("using uploads in content", () => {
  it("attaches the caller's own upload and marks it as used", async () => {
    const { token } = await loginAs("EDITOR");
    const img = (await upload(token, JPEG).expect(201)).body.data;
    const created = await news(token, { featuredImage: img }).expect(201);
    expect(created.body.data.featuredImage).toEqual({ url: img.url, publicId: img.publicId, width: 1200, height: 800 }); // the upload "id" is not stored
    expect((await MediaAsset.findOne({ publicId: img.publicId }))?.attachedTo).toMatchObject({ resource: "news", id: created.body.data.id });
  });

  it("refuses to reuse a file that is already in use", async () => {
    const { token } = await loginAs("ADMIN");
    const img = (await upload(token, JPEG).expect(201)).body.data;
    await news(token, { featuredImage: img }).expect(201);
    await news(token, { title: { en: "Another article" }, featuredImage: img }).expect(422);
  });

  it("refuses another person's upload, unknown files and tampered URLs with the same generic error", async () => {
    const a = await loginAs("EDITOR", { email: "a@example.org" });
    const b = await loginAs("EDITOR", { email: "b@example.org" });
    const img = (await upload(a.token, JPEG).expect(201)).body.data;

    const others = await news(b.token, { featuredImage: img }).expect(422);
    const unknown = await news(b.token, { featuredImage: { url: imageUrl("demo-cloud", `iqra/images/${"a".repeat(32)}`), publicId: `iqra/images/${"a".repeat(32)}` } }).expect(422);
    const tampered = await news(a.token, { featuredImage: { ...img, url: imageUrl("demo-cloud", img.publicId, "e_blur:2000") } }).expect(422);
    expect(others.body.message).toBe(unknown.body.message);
    expect(others.body.message).toBe(tampered.body.message);
  });

  it("deletes the old file from storage when an image is replaced or removed", async () => {
    const { token } = await loginAs("ADMIN");
    const a = (await upload(token, JPEG).expect(201)).body.data;
    const b = (await upload(token, PNG, { type: "image/png", filename: "b.png" }).expect(201)).body.data;
    const created = await news(token, { featuredImage: a }).expect(201);
    const id = created.body.data.id;

    await request(app).patch(`/api/v1/news/${id}`).set(bearer(token)).send({ featuredImage: b }).expect(200);
    expect(mediaStorage.destroy).toHaveBeenCalledWith(a.publicId, "image");
    expect(await MediaAsset.exists({ publicId: a.publicId })).toBeNull();
    expect((await MediaAsset.findOne({ publicId: b.publicId }))?.attachedTo).toMatchObject({ id });

    await request(app).patch(`/api/v1/news/${id}`).set(bearer(token)).send({ featuredImage: null }).expect(200);
    expect(mediaStorage.destroy).toHaveBeenCalledWith(b.publicId, "image");
    expect(await MediaAsset.countDocuments()).toBe(0);
  });

  it("deletes the files when the content is deleted", async () => {
    const { token } = await loginAs("ADMIN");
    const img = (await upload(token, JPEG).expect(201)).body.data;
    const created = await news(token, { featuredImage: img }).expect(201);
    await request(app).delete(`/api/v1/news/${created.body.data.id}`).set(bearer(token)).expect(200);
    expect(mediaStorage.destroy).toHaveBeenCalledWith(img.publicId, "image");
    expect(await MediaAsset.countDocuments()).toBe(0);
  });

  it("keeps the previous image when a save fails", async () => {
    const { token } = await loginAs("ADMIN");
    const a = (await upload(token, JPEG).expect(201)).body.data;
    const b = (await upload(token, PNG, { type: "image/png", filename: "b.png" }).expect(201)).body.data;
    const ev = { title: { en: "Free eye camp" }, description: { en: "A free eye check-up camp for the community." }, location: { en: "Community hall" }, startDate: new Date(Date.now() + 5 * 86400000).toISOString() };
    const created = await request(app).post("/api/v1/events").set(bearer(token)).send({ ...ev, endDate: new Date(Date.now() + 6 * 86400000).toISOString(), coverImage: a }).expect(201);
    // New cover + a start date after the stored end date: the model refuses to save.
    await request(app).patch(`/api/v1/events/${created.body.data.id}`).set(bearer(token)).send({ coverImage: b, startDate: new Date(Date.now() + 30 * 86400000).toISOString() }).expect(422);
    expect(mediaStorage.destroy).not.toHaveBeenCalled();
    expect((await MediaAsset.findOne({ publicId: a.publicId }))?.attachedTo).toBeTruthy(); // still in use
    expect((await MediaAsset.findOne({ publicId: b.publicId }))?.attachedTo ?? null).toBeNull(); // released again
  });
});

describe("deleting an unused upload", () => {
  it("lets the uploader delete it, but not other editors, and not while it is in use", async () => {
    const a = await loginAs("EDITOR", { email: "a@example.org" });
    const b = await loginAs("EDITOR", { email: "b@example.org" });
    const root = await loginAs("SUPER_ADMIN");
    const first = (await upload(a.token, JPEG).expect(201)).body.data;
    await request(app).delete(`/api/v1/media/${first.id}`).set(bearer(b.token)).expect(403);
    await request(app).delete(`/api/v1/media/${first.id}`).set(bearer(a.token)).expect(200);
    expect(mediaStorage.destroy).toHaveBeenCalledWith(first.publicId, "image");

    const second = (await upload(a.token, JPEG).expect(201)).body.data;
    await news(a.token, { featuredImage: second }).expect(201);
    await request(app).delete(`/api/v1/media/${second.id}`).set(bearer(a.token)).expect(409); // in use

    const third = (await upload(a.token, JPEG).expect(201)).body.data;
    await request(app).delete(`/api/v1/media/${third.id}`).set(bearer(root.token)).expect(200); // SUPER_ADMIN may
    await request(app).delete("/api/v1/media/64b7f0f0f0f0f0f0f0f0f0f0").set(bearer(root.token)).expect(404);
    await request(app).delete("/api/v1/media/nope").set(bearer(root.token)).expect(422);
  });
});

describe("orphan cleanup", () => {
  it("removes stale unused uploads and unfinished video slots, and nothing else", async () => {
    const { user } = await loginAs("ADMIN");
    const hours = (h: number) => new Date(Date.now() - h * 3600_000);
    const age = (publicId: string, when: Date) => MediaAsset.collection.updateOne({ publicId }, { $set: { createdAt: when } });

    await seedImage(user._id, "old-unused");
    await seedImage(user._id, "recent-unused");
    await seedImage(user._id, "old-attached");
    await MediaAsset.updateOne({ publicId: "old-attached" }, { $set: { attachedTo: { resource: "news", id: "x" } } });
    await MediaAsset.create({ publicId: "old-slot", kind: "video", state: "PENDING", uploadedBy: user._id });
    await MediaAsset.create({ publicId: "recent-slot", kind: "video", state: "PENDING", uploadedBy: user._id });
    await age("old-unused", hours(48));
    await age("old-attached", hours(48));
    await age("old-slot", hours(3));

    expect(await cleanupOrphans()).toBe(2);
    expect((await MediaAsset.find()).map((a) => a.publicId).sort()).toEqual(["old-attached", "recent-slot", "recent-unused"]);
    expect(mediaStorage.destroy).toHaveBeenCalledWith("old-unused", "image");
    expect(mediaStorage.destroy).toHaveBeenCalledWith("old-slot", "video");
  });
});
