import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { GalleryItem } from "../src/modules/gallery/gallery.model";
import { MediaAsset } from "../src/modules/media/media.model";
import { AppError } from "../src/utils/AppError";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { EXE, JPEG, PNG } from "./helpers/files";
import { resetIdentityMock } from "./mocks/identity.mock";
import { mediaStorage, resetStorageMock, setRemoteVideo } from "./mocks/storage.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));
vi.mock("../src/services/cloudinary.service", async () => await import("./mocks/storage.mock"));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
type F = { buf: Buffer; name: string; type: string };
const jpg = (name = "a.jpg"): F => ({ buf: JPEG, name, type: "image/jpeg" });

const uploadPhotos = (token: string, files: F[], fields: Record<string, string> = { titleEn: "Relief distribution", category: "RELIEF" }) => {
  let r = request(app).post("/api/v1/gallery").set(bearer(token));
  for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
  for (const f of files) r = r.attach("images", f.buf, { filename: f.name, contentType: f.type });
  return r;
};

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
  resetStorageMock();
});

describe("photo gallery: uploading", () => {
  it("uploads several images in one request as drafts, each attached to its own gallery item", async () => {
    const { token } = await loginAs("EDITOR");
    const res = await uploadPhotos(token, [jpg("a.jpg"), { buf: PNG, name: "b.png", type: "image/png" }]).expect(201);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data.map((i: { status: string }) => i.status)).toEqual(["DRAFT", "DRAFT"]);
    expect(new Set(res.body.data.map((i: { image: { publicId: string } }) => i.image.publicId)).size).toBe(2);
    expect(await GalleryItem.countDocuments()).toBe(2);
    expect(await MediaAsset.countDocuments({ "attachedTo.resource": "gallery" })).toBe(2);
  });

  it("checks every file before uploading any: one bad file rejects the whole request", async () => {
    const { token } = await loginAs("ADMIN");
    await uploadPhotos(token, [jpg(), { buf: EXE, name: "x.jpg", type: "image/jpeg" }]).expect(415);
    expect(mediaStorage.uploadBuffer).not.toHaveBeenCalled();
    expect(await GalleryItem.countDocuments()).toBe(0);
  });

  it("undoes everything when storage fails halfway", async () => {
    const { token } = await loginAs("ADMIN");
    let calls = 0;
    mediaStorage.uploadBuffer.mockImplementation(async (buffer, opts) => {
      if (++calls === 2) throw new AppError(502, "Media storage is temporarily unavailable");
      return { publicId: opts.publicId, format: "jpg", bytes: buffer.length, width: 1200, height: 800 };
    });
    await uploadPhotos(token, [jpg("a.jpg"), jpg("b.jpg")]).expect(502);
    expect(await GalleryItem.countDocuments()).toBe(0);
    expect(await MediaAsset.countDocuments()).toBe(0);
    expect(mediaStorage.destroy).toHaveBeenCalled(); // the first file was deleted from storage again
  });

  it("refuses an unknown event and cleans up the uploaded file", async () => {
    const { token } = await loginAs("ADMIN");
    await uploadPhotos(token, [jpg()], { titleEn: "Camp photo", category: "EVENTS", event: "64b7f0f0f0f0f0f0f0f0f0f0" }).expect(422);
    expect(await GalleryItem.countDocuments()).toBe(0);
    expect(await MediaAsset.countDocuments()).toBe(0);
    expect(mediaStorage.destroy).toHaveBeenCalled();
  });

  it("validates the form before touching storage", async () => {
    const { token } = await loginAs("ADMIN");
    await uploadPhotos(token, [jpg()], { category: "RELIEF" }).expect(422); // no title
    await uploadPhotos(token, [jpg()], { titleEn: "Photo", category: "MAGIC" }).expect(422);
    await uploadPhotos(token, [jpg()], { titleEn: "Photo", category: "RELIEF", status: "PUBLISHED" }).expect(422);
    await uploadPhotos(token, [], { titleEn: "Photo", category: "RELIEF" }).expect(400); // no files
    await uploadPhotos(token, Array.from({ length: 11 }, (_, i) => jpg(`${i}.jpg`))).expect(400); // too many
    expect(mediaStorage.uploadBuffer).not.toHaveBeenCalled();
  });

  it("is limited to roles with gallery:upload", async () => {
    await request(app).post("/api/v1/gallery").expect(401);
    for (const role of ["VIEWER", "FINANCE_ADMIN"] as const) await uploadPhotos((await loginAs(role)).token, [jpg()]).expect(403);
    const editor = await loginAs("EDITOR");
    const created = await uploadPhotos(editor.token, [jpg()]).expect(201);
    await request(app).patch(`/api/v1/gallery/${created.body.data[0].id}/publish`).set(bearer(editor.token)).expect(403); // editors cannot publish
  });
});

describe("photo gallery: publishing and delivery", () => {
  let adminCount = 0; // each call signs in a distinct administrator (emails are unique)
  async function publishedPhoto(category = "RELIEF") {
    const admin = await loginAs("ADMIN", { email: `gallery-admin-${++adminCount}@example.org` });
    const created = await uploadPhotos(admin.token, [jpg()], { titleEn: "Relief distribution", titleBn: "ত্রাণ বিতরণ", category }).expect(201);
    const id = created.body.data[0].id as string;
    await request(app).patch(`/api/v1/gallery/${id}/publish`).set(bearer(admin.token)).expect(200);
    return { admin, id, publicId: created.body.data[0].image.publicId as string };
  }

  it("hides drafts and serves a responsive public shape", async () => {
    const admin = await loginAs("ADMIN");
    await uploadPhotos(admin.token, [jpg()]).expect(201);
    expect((await request(app).get("/api/v1/gallery").expect(200)).body.data).toHaveLength(0);

    const { id } = await publishedPhoto();
    const item = (await request(app).get(`/api/v1/gallery/${id}`).expect(200)).body.data;
    expect(item.src).toMatch(/^https:\/\/res\.cloudinary\.com\/demo-cloud\/image\/upload\/f_auto,q_auto\//);
    expect(item.srcSet).toContain("c_limit,w_800,f_auto,q_auto");
    expect(item.thumbnail).toContain("c_fill,w_400,h_300");
    expect(item).toMatchObject({ width: 1200, height: 800, category: "relief", alt: { en: "Relief distribution", bn: "ত্রাণ বিতরণ" } });
    for (const hidden of ["status", "createdBy", "image", "publicId"]) expect(item).not.toHaveProperty(hidden);
  });

  it("filters by category and event", async () => {
    await publishedPhoto("RELIEF");
    await publishedPhoto("EDUCATION");
    expect((await request(app).get("/api/v1/gallery?category=EDUCATION").expect(200)).body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/gallery?category=COMMUNITY").expect(200)).body.data).toHaveLength(0);
    await request(app).get("/api/v1/gallery?category=NOPE").expect(422);
  });

  it("links photos to an event and filters by it", async () => {
    const admin = await loginAs("ADMIN");
    const ev = await request(app).post("/api/v1/events").set(bearer(admin.token)).send({
      title: { en: "Free eye camp" }, description: { en: "A free eye check-up camp for the community." }, location: { en: "Community hall" }, startDate: new Date().toISOString(),
    }).expect(201);
    const photo = await uploadPhotos(admin.token, [jpg()], { titleEn: "Eye camp", category: "EVENTS", event: ev.body.data.id }).expect(201);
    await request(app).patch(`/api/v1/gallery/${photo.body.data[0].id}/publish`).set(bearer(admin.token)).expect(200);
    expect((await request(app).get(`/api/v1/gallery?event=${ev.body.data.id}`).expect(200)).body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/gallery?event=64b7f0f0f0f0f0f0f0f0f0f0").expect(200)).body.data).toHaveLength(0);
  });

  it("edits metadata but not the image, and validates the event", async () => {
    const { admin, id } = await publishedPhoto();
    const ok = await request(app).patch(`/api/v1/gallery/${id}`).set(bearer(admin.token)).send({ title: { en: "New title" }, category: "COMMUNITY" }).expect(200);
    expect(ok.body.data).toMatchObject({ category: "COMMUNITY", title: { en: "New title" } });
    await request(app).patch(`/api/v1/gallery/${id}`).set(bearer(admin.token)).send({ event: "64b7f0f0f0f0f0f0f0f0f0f0" }).expect(422);
    await request(app).patch(`/api/v1/gallery/${id}`).set(bearer(admin.token)).send({ image: { url: "https://evil.example/x.jpg", publicId: "x" } }).expect(422);
  });

  it("deletes the image from storage together with the item", async () => {
    const { admin, id, publicId } = await publishedPhoto();
    await request(app).delete(`/api/v1/gallery/${id}`).set(bearer(admin.token)).expect(200);
    expect(mediaStorage.destroy).toHaveBeenCalledWith(publicId, "image");
    expect(await MediaAsset.countDocuments()).toBe(0);
    await request(app).get(`/api/v1/gallery/${id}`).expect(404);
  });
});

describe("video gallery: YouTube", () => {
  const ID = "dQw4w9WgXcQ";
  const yt = (o: object = {}) => ({ videoType: "YOUTUBE", url: `https://www.youtube.com/watch?v=${ID}`, title: { en: "Our work in 2026" }, category: "DOCUMENTARY", ...o });
  const post = (token: string, body: object) => request(app).post("/api/v1/videos").set(bearer(token)).send(body);

  it("stores only the video id and derives every link on the server", async () => {
    const { token } = await loginAs("EDITOR");
    for (const url of [`https://youtu.be/${ID}`, `https://www.youtube.com/embed/${ID}`, `https://www.youtube.com/shorts/${ID}`]) {
      const res = await post(token, yt({ url })).expect(201);
      expect(res.body.data).toMatchObject({ videoType: "YOUTUBE", youtubeId: ID, status: "DRAFT", videoUrl: `https://www.youtube.com/watch?v=${ID}`, thumbnail: `https://i.ytimg.com/vi/${ID}/hqdefault.jpg` });
      expect(res.body.data).not.toHaveProperty("url");
    }
  });

  it.each([
    ["another site", "https://evil.example/watch?v=dQw4w9WgXcQ"],
    ["plain http", "http://www.youtube.com/watch?v=dQw4w9WgXcQ"],
    ["look-alike domain", "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ"],
    ["pasted iframe HTML", '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>'],
    ["javascript url", "javascript:alert(1)"],
    ["bad id", "https://www.youtube.com/watch?v=nope"],
  ])("rejects %s", async (_name, url) => {
    const { token } = await loginAs("ADMIN");
    await post(token, yt({ url })).expect(422);
  });

  it("is strict about the shape of the request", async () => {
    const { token } = await loginAs("ADMIN");
    await post(token, yt({ publicId: `iqra/videos/${"a".repeat(32)}` })).expect(422); // mixes both sources
    await post(token, { videoType: "VIMEO", url: "https://vimeo.com/1", title: { en: "Some video" }, category: "EVENT" }).expect(422);
    await post(token, yt({ category: undefined })).expect(422);
    await post(token, yt({ title: { en: "<script>alert(1)</script>" } })).expect(422);
    await post(token, yt({ status: "PUBLISHED" })).expect(422);
  });

  it("publishes with a privacy-friendly embed link and no internal fields", async () => {
    const admin = await loginAs("ADMIN");
    const created = await post(admin.token, yt()).expect(201);
    expect((await request(app).get("/api/v1/videos").expect(200)).body.data).toHaveLength(0);
    await request(app).patch(`/api/v1/videos/${created.body.data.id}/publish`).set(bearer(admin.token)).expect(200);
    const video = (await request(app).get(`/api/v1/videos/${created.body.data.id}`).expect(200)).body.data;
    expect(video).toMatchObject({ youtubeId: ID, embedUrl: `https://www.youtube-nocookie.com/embed/${ID}`, src: null, category: "documentary" });
    for (const hidden of ["status", "createdBy", "videoUrl"]) expect(video).not.toHaveProperty(hidden);
    expect((await request(app).get("/api/v1/videos?category=EVENT").expect(200)).body.data).toHaveLength(0);
  });

  it("allows editing the text but never the source", async () => {
    const admin = await loginAs("ADMIN");
    const created = await post(admin.token, yt()).expect(201);
    const patch = (b: object) => request(app).patch(`/api/v1/videos/${created.body.data.id}`).set(bearer(admin.token)).send(b);
    await patch({ title: { en: "A better title" } }).expect(200);
    await patch({ url: "https://www.youtube.com/watch?v=aaaaaaaaaaa" }).expect(422);
    await patch({ videoType: "CLOUDINARY" }).expect(422);
    await patch({ youtubeId: "aaaaaaaaaaa" }).expect(422);
  });

  it("follows the same permissions as other content", async () => {
    await post((await loginAs("VIEWER")).token, yt()).expect(403);
    const editor = await loginAs("EDITOR");
    const created = await post(editor.token, yt()).expect(201);
    await request(app).patch(`/api/v1/videos/${created.body.data.id}/publish`).set(bearer(editor.token)).expect(403);
  });
});

describe("video gallery: Cloudinary uploads", () => {
  const cl = (publicId: string, o: object = {}) => ({ videoType: "CLOUDINARY", publicId, title: { en: "Annual meeting" }, category: "EVENT", ...o });
  const post = (token: string, body: object) => request(app).post("/api/v1/videos").set(bearer(token)).send(body);
  const sign = (token: string) => request(app).post("/api/v1/media/video-signature").set(bearer(token));

  it("issues signed upload fields and records a pending slot", async () => {
    const { token, user } = await loginAs("EDITOR");
    const res = await sign(token).expect(200);
    expect(res.body.data.publicId).toMatch(/^iqra\/videos\/[a-f0-9]{32}$/);
    expect(res.body.data.fields).toMatchObject({ signature: "test-signature", public_id: res.body.data.publicId, allowed_formats: "mp4,webm,mov" });
    expect(res.body.data.allowedFormats).toEqual(["mp4", "webm", "mov"]);
    expect(await MediaAsset.findOne({ publicId: res.body.data.publicId })).toMatchObject({ kind: "video", state: "PENDING" });
    expect(String((await MediaAsset.findOne())!.uploadedBy)).toBe(String(user._id));
  });

  it("limits unfinished slots and requires the right permission", async () => {
    await sign((await loginAs("VIEWER")).token).expect(403);
    await request(app).post("/api/v1/media/video-signature").expect(401);
    const { token } = await loginAs("EDITOR");
    for (let i = 0; i < 5; i++) await sign(token).expect(200);
    await sign(token).expect(429);
  });

  it("saves a video only after Cloudinary confirms the file, then attaches it", async () => {
    const { token } = await loginAs("EDITOR");
    const { publicId } = (await sign(token).expect(200)).body.data;

    await post(token, cl(publicId)).expect(422); // the browser has not uploaded it yet

    setRemoteVideo(publicId, { bytes: 5_000_000, duration: 42 });
    const created = await post(token, cl(publicId)).expect(201);
    expect(created.body.data).toMatchObject({
      videoType: "CLOUDINARY", cloudinaryPublicId: publicId, duration: 42, bytes: 5_000_000,
      videoUrl: `https://res.cloudinary.com/demo-cloud/video/upload/q_auto/${publicId}.mp4`,
      thumbnail: `https://res.cloudinary.com/demo-cloud/video/upload/so_0,f_jpg,w_800,q_auto/${publicId}.jpg`,
    });
    expect(await MediaAsset.findOne({ publicId })).toMatchObject({ state: "READY", attachedTo: { resource: "videos" } });
    await post(token, cl(publicId, { title: { en: "Second try" } })).expect(422); // cannot be used twice
  });

  it("refuses video ids that were not issued to the caller", async () => {
    const a = await loginAs("EDITOR", { email: "a@example.org" });
    const b = await loginAs("EDITOR", { email: "b@example.org" });
    const { publicId } = (await sign(a.token).expect(200)).body.data;
    setRemoteVideo(publicId);
    await post(b.token, cl(publicId)).expect(422);
    await post(b.token, cl(`iqra/videos/${"c".repeat(32)}`)).expect(422);
    await post(b.token, cl("../../secret")).expect(422);
  });

  it("deletes files with a wrong format or too large, from storage as well", async () => {
    const { token } = await loginAs("EDITOR");
    const first = (await sign(token).expect(200)).body.data.publicId;
    setRemoteVideo(first, { format: "avi" });
    await post(token, cl(first)).expect(422);
    expect(mediaStorage.destroy).toHaveBeenCalledWith(first, "video");
    expect(await MediaAsset.exists({ publicId: first })).toBeNull();

    const second = (await sign(token).expect(200)).body.data.publicId;
    setRemoteVideo(second, { bytes: 300 * 1024 * 1024 });
    await post(token, cl(second)).expect(422);
    expect(mediaStorage.destroy).toHaveBeenCalledWith(second, "video");
  });

  it("deletes the video file from storage when the video is deleted", async () => {
    const admin = await loginAs("ADMIN");
    const { publicId } = (await sign(admin.token).expect(200)).body.data;
    setRemoteVideo(publicId);
    const created = await post(admin.token, cl(publicId)).expect(201);
    await request(app).delete(`/api/v1/videos/${created.body.data.id}`).set(bearer(admin.token)).expect(200);
    expect(mediaStorage.destroy).toHaveBeenCalledWith(publicId, "video");
    expect(await MediaAsset.countDocuments()).toBe(0);
  });
});
