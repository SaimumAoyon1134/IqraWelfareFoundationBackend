import type { HydratedDocument } from "mongoose";
import type { Request } from "express";
import { notifyContactMessage } from "../../services/notification.service";
import { AppError } from "../../utils/AppError";
import { buildPagination, skipFor } from "../../utils/pagination";
import { escapeRegex } from "../../utils/validators";
import { recordAudit, type AuditContext } from "../audit/audit.service";
import { ContactMessage, type ContactStatus, type IContactMessage } from "./contact.model";
import type { ContactBody, ListContactQuery } from "./contact.validation";

const toDto = (m: HydratedDocument<IContactMessage>) => ({
  id: String(m._id),
  name: m.name,
  email: m.email,
  phone: m.phone ?? null,
  subject: m.subject,
  message: m.message,
  status: m.status,
  handledBy: m.handledBy ? String(m.handledBy) : null,
  createdAt: m.createdAt,
});

/** Public: stores the message, then tells the foundation by email (best effort). */
export async function submitContact(input: ContactBody, req: Request): Promise<void> {
  if (input.website) return; // honeypot filled: report success, store nothing
  await ContactMessage.create({
    name: input.name,
    email: input.email,
    subject: input.subject,
    message: input.message,
    ...(input.phone && { phone: input.phone }),
    ...(req.ip && { ip: req.ip }),
    userAgent: req.header("user-agent")?.slice(0, 200),
  });
  void notifyContactMessage({ name: input.name, email: input.email, phone: input.phone, subject: input.subject, message: input.message });
}

export async function listMessages(q: ListContactQuery) {
  const filter: Record<string, unknown> = {};
  if (q.status) filter.status = q.status;
  if (q.search) {
    const re = new RegExp(escapeRegex(q.search), "i");
    filter.$or = [{ name: re }, { email: re }, { subject: re }];
  }
  const [docs, total] = await Promise.all([
    ContactMessage.find(filter).sort({ createdAt: -1 }).skip(skipFor(q.page, q.limit)).limit(q.limit),
    ContactMessage.countDocuments(filter),
  ]);
  return { items: docs.map(toDto), pagination: buildPagination(q.page, q.limit, total) };
}

async function findOrThrow(id: string) {
  const doc = await ContactMessage.findById(id);
  if (!doc) throw AppError.notFound("Message not found");
  return doc;
}

export const getMessage = async (id: string) => toDto(await findOrThrow(id));

export async function updateStatus(id: string, status: ContactStatus, ctx: AuditContext) {
  const doc = await findOrThrow(id);
  doc.status = status;
  if (status === "HANDLED" && ctx.actor?.id) doc.set("handledBy", ctx.actor.id);
  await doc.save();
  await recordAudit({ action: "CONTACT_MESSAGE_UPDATED", actor: ctx.actor, targetType: "ContactMessage", targetId: id, metadata: { status }, req: ctx.req });
  return toDto(doc);
}

/** Personal data: administrators can delete a message (for example on a privacy request). */
export async function deleteMessage(id: string, ctx: AuditContext): Promise<void> {
  const doc = await findOrThrow(id);
  await doc.deleteOne();
  await recordAudit({ action: "CONTACT_MESSAGE_DELETED", actor: ctx.actor, targetType: "ContactMessage", targetId: id, req: ctx.req });
}
