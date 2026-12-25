import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const story = (title: string) => ({ title: { en: title }, excerpt: { en: "A short summary of the story." }, content: { en: "The full text of the story." } });

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
});

describe("admin lists: most recently edited first", () => {
  it("puts drafts and just-edited items at the top, which the publish-date sort cannot do", async () => {
    const { token } = await loginAs("ADMIN");
    const create = async (title: string) => (await request(app).post("/api/v1/news").set(bearer(token)).send(story(title)).expect(201)).body.data.id as string;
    const first = await create("First story");
    await create("Second story");
    await create("Third story");
    await request(app).patch(`/api/v1/news/${first}`).set(bearer(token)).send({ author: "Someone Else" }).expect(200); // edit the oldest

    const res = await request(app).get("/api/v1/news/manage?sort=updated").set(bearer(token)).expect(200);
    expect(res.body.data.map((n: { title: { en: string } }) => n.title.en)).toEqual(["First story", "Third story", "Second story"]);
  });

  it("is available on every module, and other sort names still work and are still checked", async () => {
    const { token } = await loginAs("ADMIN");
    for (const path of ["news", "notices", "events", "activities", "projects", "gallery", "videos", "organization-members", "history"]) {
      await request(app).get(`/api/v1/${path}/manage?sort=updated`).set(bearer(token)).expect(200);
    }
    await request(app).get("/api/v1/news/manage?sort=title").set(bearer(token)).expect(200);
    await request(app).get("/api/v1/news/manage?sort=hax").set(bearer(token)).expect(422);
    await request(app).get("/api/v1/news?sort=updated").expect(200); // harmless on the public list: it still shows published items only
  });
});

describe("tags", () => {
  it("accept Bangla words with vowel signs and conjuncts, and still refuse symbols", async () => {
    const { token } = await loginAs("ADMIN");
    const post = (tags: string[]) => request(app).post("/api/v1/news").set(bearer(token)).send({ ...story("Tagged story"), tags });
    const ok = await post(["বন্যা ত্রাণ", "শীতবস্ত্র", "relief", "winter drive 2026"]).expect(201);
    expect(ok.body.data.tags).toEqual(["বন্যা ত্রাণ", "শীতবস্ত্র", "relief", "winter drive 2026"]);
    for (const bad of ["bad!tag", "<b>x</b>", "-leading", " ", "a".repeat(31)]) await post([bad]).expect(422);
  });
});
