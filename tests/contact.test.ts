import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { AuditLog } from "../src/modules/audit/audit.model";
import { ContactMessage } from "../src/modules/contact/contact.model";
import { notifyContactMessage } from "../src/services/notification.service";
import { clearDb, loginAs, startDb, stopDb } from "./helpers/db";
import { resetIdentityMock } from "./mocks/identity.mock";

vi.mock("../src/services/identity.service", async () => await import("./mocks/identity.mock"));
vi.mock("../src/services/notification.service", () => ({ notifyContactMessage: vi.fn(async () => undefined) }));

const app = createApp();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const message = (o: object = {}) => ({ name: "Visitor", email: "Visitor@Example.org", subject: "Question", message: "I would like to know how to volunteer.", ...o });
const send = (o: object = {}) => request(app).post("/api/v1/contact").send(message(o));

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetIdentityMock();
  vi.mocked(notifyContactMessage).mockClear();
});

describe("public contact form", () => {
  it("stores the message, normalises the email and notifies the foundation", async () => {
    const res = await send({ phone: "+8801700000000" }).expect(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeNull(); // nothing about the stored record is revealed
    const stored = await ContactMessage.findOne();
    expect(stored).toMatchObject({ email: "visitor@example.org", status: "NEW", phone: "+8801700000000" });
    expect(notifyContactMessage).toHaveBeenCalledTimes(1);
  });

  it("silently accepts but discards honeypot submissions", async () => {
    await send({ website: "http://spam.example" }).expect(201);
    expect(await ContactMessage.countDocuments()).toBe(0);
    expect(notifyContactMessage).not.toHaveBeenCalled();
  });

  it("validates input", async () => {
    await send({ message: "short" }).expect(422);
    await send({ email: "nope" }).expect(422);
    await send({ phone: "abc" }).expect(422);
    await send({ message: "Click <a href='http://evil.example'>here</a> for a prize please" }).expect(422);
    await send({ subject: "Line one\r\nBcc: attacker@example.org" }).expect(201); // header injection: line breaks are flattened
    expect((await ContactMessage.findOne({ subject: /Line one/ }))?.subject).not.toMatch(/[\r\n]/);
    await send({ role: "ADMIN" }).expect(422); // unknown field
    await send({ name: { $gt: "" } }).expect(400);
  });
});

describe("admin inbox", () => {
  it("is limited to roles with messages:* permissions", async () => {
    await send().expect(201);
    await request(app).get("/api/v1/contact-messages").expect(401);
    for (const role of ["EDITOR", "VIEWER", "FINANCE_ADMIN"] as const) {
      const { token } = await loginAs(role);
      await request(app).get("/api/v1/contact-messages").set(bearer(token)).expect(403);
    }
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const) {
      const { token } = await loginAs(role);
      const res = await request(app).get("/api/v1/contact-messages").set(bearer(token)).expect(200);
      expect(res.body.data[0]).toMatchObject({ email: "visitor@example.org", status: "NEW" });
    }
  });

  it("updates status (audited), filters, and deletes on request", async () => {
    await send().expect(201);
    const admin = await loginAs("ADMIN");
    const id = String((await ContactMessage.findOne())!._id);
    const updated = await request(app).patch(`/api/v1/contact-messages/${id}`).set(bearer(admin.token)).send({ status: "HANDLED" }).expect(200);
    expect(updated.body.data.status).toBe("HANDLED");
    expect(updated.body.data.handledBy).toBe(String(admin.user._id));
    expect((await request(app).get("/api/v1/contact-messages?status=NEW").set(bearer(admin.token)).expect(200)).body.data).toHaveLength(0);
    await request(app).patch(`/api/v1/contact-messages/${id}`).set(bearer(admin.token)).send({ status: "DELETED" }).expect(422);

    await request(app).delete(`/api/v1/contact-messages/${id}`).set(bearer(admin.token)).expect(200);
    expect(await ContactMessage.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: "CONTACT_MESSAGE_UPDATED" })).toBe(1);
    expect(await AuditLog.countDocuments({ action: "CONTACT_MESSAGE_DELETED" })).toBe(1);
  });
});
