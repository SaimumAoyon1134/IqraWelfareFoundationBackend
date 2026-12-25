import type { HydratedDocument } from "mongoose";
import { AppError } from "../../utils/AppError";
import { toLoc } from "../../utils/localized";
import { maskValue } from "../../utils/text";
import { recordAudit, type AuditContext } from "../audit/audit.service";
import { FRONTEND_METHOD_ID, PaymentChannel, type IPaymentChannel, type PaymentMethod } from "./channel.model";
import type { AuthUser } from "../auth/auth.types";

type Details = IPaymentChannel["details"];
type Ctx = AuditContext & { actor: AuthUser };

const toAdminDto = (c: HydratedDocument<IPaymentChannel>) => ({
  method: c.method,
  details: c.details.map((d) => ({ label: { en: d.label.en, bn: d.label.bn ?? null }, value: d.value })),
  verified: c.verified,
  verifiedAt: c.verifiedAt ?? null,
  verifiedBy: c.verifiedBy ? String(c.verifiedBy) : null,
  updatedBy: String(c.updatedBy),
  updatedAt: c.updatedAt,
});

/** Audit entries show WHAT changed but never the full number: "****5678". */
const masks = (details: Details) => details.map((d) => maskValue(d.value)).join(",");

async function findOrThrow(method: PaymentMethod) {
  const channel = await PaymentChannel.findOne({ method });
  if (!channel) throw AppError.notFound("Payment channel not found");
  return channel;
}

/** PUBLIC: verified channels only, shaped like the frontend's DonationMethod. */
export async function listPublicMethods() {
  const channels = await PaymentChannel.find({ verified: true });
  return channels.map((c) => ({
    id: FRONTEND_METHOD_ID[c.method],
    verified: true as const,
    details: c.details.map((d) => ({ label: toLoc(d.label), value: d.value })),
  }));
}

export async function listChannels() {
  return (await PaymentChannel.find().sort({ method: 1 })).map(toAdminDto);
}

export async function getChannel(method: PaymentMethod) {
  return toAdminDto(await findOrThrow(method));
}

export async function createChannel(input: { method: PaymentMethod; details: Details }, ctx: Ctx) {
  if (await PaymentChannel.exists({ method: input.method })) throw AppError.conflict("This payment channel already exists");
  const channel = await PaymentChannel.create({ method: input.method, details: input.details, verified: false, createdBy: ctx.actor.id, updatedBy: ctx.actor.id });
  await recordAudit({
    action: "PAYMENT_CHANNEL_CREATED", actor: ctx.actor, targetType: "PaymentChannel", targetId: input.method,
    metadata: { method: input.method, values: masks(input.details) }, req: ctx.req,
  });
  return toAdminDto(channel);
}

/** Changing the details ALWAYS removes verification: the new numbers must be re-checked by someone else. */
export async function updateChannel(method: PaymentMethod, details: Details, ctx: Ctx) {
  const channel = await findOrThrow(method);
  const before = masks(channel.details);
  const wasVerified = channel.verified;
  channel.details = details;
  channel.verified = false;
  channel.set({ verifiedAt: null, verifiedBy: null, updatedBy: ctx.actor.id });
  await channel.save();
  await recordAudit({
    action: "PAYMENT_CHANNEL_UPDATED", actor: ctx.actor, targetType: "PaymentChannel", targetId: method,
    metadata: { method, wasVerified, from: before, to: masks(details) }, req: ctx.req,
  });
  return toAdminDto(channel);
}

/** Two-person rule: whoever last changed the details cannot be the one who verifies them. */
export async function verifyChannel(method: PaymentMethod, ctx: Ctx) {
  const channel = await findOrThrow(method);
  if (channel.details.length === 0) throw AppError.conflict("Add payment details before verifying");
  if (String(channel.updatedBy) === ctx.actor.id) {
    throw AppError.forbidden("A different administrator must verify these details", "FOUR_EYES_REQUIRED");
  }
  // Only succeeds if the details did not change since we read them (updatedAt is bumped by every edit).
  const updated = await PaymentChannel.findOneAndUpdate(
    { _id: channel._id, updatedAt: channel.updatedAt },
    { $set: { verified: true, verifiedAt: new Date(), verifiedBy: ctx.actor.id } },
    { new: true, timestamps: false },
  );
  if (!updated) throw AppError.conflict("The details were changed while verifying. Review them and try again");
  await recordAudit({
    action: "PAYMENT_CHANNEL_VERIFIED", actor: ctx.actor, targetType: "PaymentChannel", targetId: method,
    metadata: { method, values: masks(updated.details) }, req: ctx.req,
  });
  return toAdminDto(updated);
}

export async function unverifyChannel(method: PaymentMethod, ctx: Ctx) {
  const channel = await findOrThrow(method);
  channel.verified = false;
  channel.set({ verifiedAt: null, verifiedBy: null });
  await channel.save();
  await recordAudit({ action: "PAYMENT_CHANNEL_UNVERIFIED", actor: ctx.actor, targetType: "PaymentChannel", targetId: method, metadata: { method }, req: ctx.req });
  return toAdminDto(channel);
}
