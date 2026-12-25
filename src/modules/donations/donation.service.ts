import mongoose, { type HydratedDocument } from "mongoose";
import { createHash, randomBytes } from "node:crypto";
import type { Request } from "express";
import { CHECKOUT_REPLAY_MS, PENDING_EXPIRY_MS } from "../../constants/donation";
import { paymentGateway, type GatewayResult } from "../../services/sslcommerz.service";
import { AppError } from "../../utils/AppError";
import { toLoc } from "../../utils/localized";
import { logger } from "../../utils/logger";
import { parseWholeTaka } from "../../utils/money";
import { runInTransaction } from "../../utils/transaction";
import { recordAudit, recordAuditInSession, type ActorRef } from "../audit/audit.service";
import { Campaign } from "../campaigns/campaign.model";
import { Project } from "../projects/project.model";
import { Donation, type IDonation, type PaymentStatus } from "./donation.model";
import type { CallbackBody, CheckoutBody } from "./donation.validation";

type Doc = HydratedDocument<IDonation>;
export type CallbackKind = "success" | "fail" | "cancel" | "ipn";
export type DonationState = "verified" | "failed" | "pending" | "refunded";
interface Ctx { source: CallbackKind | "admin"; actor?: ActorRef | null }

const stateOf = (s: PaymentStatus): DonationState => s.toLowerCase() as DonationState;
const fingerprint = (i: CheckoutBody) =>
  createHash("sha256").update(JSON.stringify([i.amount, i.campaignId ?? null, i.projectId ?? null, i.donorName, i.donorEmail, i.donorPhone, i.showInPublicHistory ?? false])).digest("hex");

// ====================================================================== checkout
async function resolveTargets(input: CheckoutBody) {
  let campaign = null;
  let projectId = input.projectId;
  if (input.campaignId) {
    campaign = await Campaign.findOne({ _id: input.campaignId, status: "PUBLISHED" });
    if (!campaign) throw AppError.notFound("Campaign not found");
    const now = new Date();
    if (campaign.startDate > now || (campaign.endDate && campaign.endDate < now)) throw AppError.conflict("This campaign is not accepting donations");
    if (campaign.projectId) {
      if (projectId && String(campaign.projectId) !== projectId) throw new AppError(422, "The project does not belong to this campaign");
      projectId = String(campaign.projectId);
    }
  }
  if (projectId && !campaign && !(await Project.exists({ _id: projectId, publishStatus: "PUBLISHED" }))) throw AppError.notFound("Project not found");
  return { campaignId: campaign?._id, projectId };
}

function replay(existing: Doc, fp: string): { transactionId: string; redirectUrl: string } {
  if (existing.requestFingerprint !== fp) throw new AppError(422, "This Idempotency-Key was already used for a different request");
  const fresh = Date.now() - existing.createdAt.getTime() < CHECKOUT_REPLAY_MS;
  if (existing.paymentStatus === "PENDING" && existing.gatewayPageUrl && fresh) {
    return { transactionId: existing.transactionId, redirectUrl: existing.gatewayPageUrl };
  }
  throw AppError.conflict("This checkout is already finished or has expired. Start a new one with a new Idempotency-Key");
}

/**
 * Starts a payment. Creates a PENDING record and a gateway session; the donor is sent to the gateway's own page.
 * Nothing here marks anything as paid.
 */
export async function createCheckout(input: CheckoutBody, idempotencyKey: string | undefined, req: Request) {
  if (!paymentGateway.isConfigured()) throw new AppError(503, "Online payments are not available right now");

  const fp = fingerprint(input);
  if (idempotencyKey) {
    const existing = await Donation.findOne({ idempotencyKey });
    if (existing) return replay(existing, fp);
  }

  const targets = await resolveTargets(input);
  const transactionId = `IQ${randomBytes(10).toString("hex")}`;
  let donation!: Doc;
  try {
    donation = await Donation.create({
      transactionId,
      donorName: input.donorName,
      donorEmail: input.donorEmail,
      donorPhone: input.donorPhone,
      amount: input.amount,
      currency: "BDT",
      paymentStatus: "PENDING",
      showInPublicHistory: input.showInPublicHistory ?? false,
      ...(targets.campaignId && { campaignId: targets.campaignId }),
      ...(targets.projectId && { projectId: targets.projectId }),
      ...(idempotencyKey && { idempotencyKey, requestFingerprint: fp }),
    });
  } catch (err) {
    // Two identical requests raced: the loser gets the winner's checkout.
    if (idempotencyKey && (err as { code?: number }).code === 11000) {
      const existing = await Donation.findOne({ idempotencyKey });
      if (existing) return replay(existing, fp);
    }
    throw err;
  }

  try {
    const { redirectUrl } = await paymentGateway.createSession({
      transactionId, amount: input.amount, donor: { name: input.donorName, email: input.donorEmail, phone: input.donorPhone },
    });
    await Donation.updateOne({ _id: donation._id }, { $set: { gatewayPageUrl: redirectUrl } });
    await recordAudit({ action: "DONATION_CHECKOUT_CREATED", targetType: "Donation", targetId: transactionId, metadata: { amount: input.amount, hasCampaign: Boolean(targets.campaignId) }, req });
    return { transactionId, redirectUrl };
  } catch (err) {
    await Donation.updateOne({ _id: donation._id, paymentStatus: "PENDING" }, { $set: { paymentStatus: "FAILED", failureReason: "GATEWAY_UNAVAILABLE" } });
    throw err;
  }
}

// ====================================================================== the ONLY way a donation becomes VERIFIED
async function markFailed(donation: Doc, reason: string, ctx: Ctx): Promise<void> {
  const changed = await Donation.findOneAndUpdate(
    { _id: donation._id, paymentStatus: "PENDING" },
    { $set: { paymentStatus: "FAILED", failureReason: reason } },
    { new: true },
  );
  if (changed) {
    await recordAudit({ action: "DONATION_FAILED", actor: ctx.actor ?? null, targetType: "Donation", targetId: donation.transactionId, metadata: { reason, source: ctx.source } });
  }
}

/** Everything the gateway reports must agree with OUR record before money is counted. Returns the failed check, or null. */
function mismatch(donation: Doc, r: GatewayResult): string | null {
  if (r.tranId !== donation.transactionId) return "transaction id";
  if (parseWholeTaka(r.amount) !== donation.amount) return "amount";
  if (r.currency && r.currency !== "BDT") return "currency";
  if (!r.valId) return "validation id";
  return null;
}

/**
 * Status change + campaign total + project total + audit row, in ONE transaction: all happen or none do.
 * The conditional update is the idempotency guard: callbacks that arrive twice (browser redirect AND IPN, retries,
 * simultaneous requests) change nothing the second time, so a payment is never counted twice.
 */
async function verifyInTransaction(donation: Doc, r: GatewayResult, ctx: Ctx): Promise<void> {
  await runInTransaction(async (session) => {
    const updated = await Donation.findOneAndUpdate(
      { _id: donation._id, paymentStatus: mongoose.trusted({ $in: ["PENDING", "FAILED"] }) },
      {
        $set: { paymentStatus: "VERIFIED", verifiedAt: new Date(), gatewayValId: r.valId, ...(r.bankTranId && { transactionReference: r.bankTranId }), ...(r.channel && { gatewayChannel: r.channel }) },
        $unset: { failureReason: 1 },
      },
      { new: true, session },
    );
    if (!updated) return; // already verified by a concurrent request
    if (updated.campaignId) await Campaign.updateOne({ _id: updated.campaignId }, { $inc: { collectedAmount: updated.amount, donationCount: 1 } }, { session });
    if (updated.projectId) await Project.updateOne({ _id: updated.projectId }, { $inc: { collectedAmount: updated.amount } }, { session });
    await recordAuditInSession(session, {
      action: "DONATION_VERIFIED", actor: ctx.actor ?? null, targetType: "Donation", targetId: updated.transactionId,
      metadata: { source: ctx.source, amount: updated.amount },
    });
  });
}

async function flagMismatch(donation: Doc, check: string, ctx: Ctx): Promise<void> {
  logger.error({ transactionId: donation.transactionId, check, source: ctx.source }, "Payment gateway result does not match our record");
  await recordAudit({ action: "DONATION_GATEWAY_MISMATCH", actor: ctx.actor ?? null, targetType: "Donation", targetId: donation.transactionId, metadata: { check, source: ctx.source } });
  await markFailed(donation, "GATEWAY_MISMATCH", ctx);
}

async function applyGatewayResult(donation: Doc, result: GatewayResult, ctx: Ctx): Promise<DonationState> {
  if (donation.paymentStatus === "VERIFIED" || donation.paymentStatus === "REFUNDED") return stateOf(donation.paymentStatus);

  if (result.state === "VALID") {
    const problem = mismatch(donation, result);
    if (problem) {
      await flagMismatch(donation, problem, ctx);
      return "failed";
    }
    try {
      await verifyInTransaction(donation, result, ctx);
    } catch (err) {
      if ((err as { code?: number }).code === 11000) { // this gateway payment already verified a different donation
        await flagMismatch(donation, "validation id reused", ctx);
        return "failed";
      }
      throw err;
    }
    return "verified";
  }
  if (result.state === "INVALID") {
    await markFailed(donation, ctx.source === "cancel" ? "CANCELLED" : "FAILED", ctx);
    return "failed";
  }
  return stateOf(donation.paymentStatus); // the gateway could not tell us: leave everything as it is
}

/**
 * Handles the browser redirect (success / fail / cancel) and the server-to-server notification (ipn).
 * NOTHING in the request is believed: we only read the transaction id and the validation id, then ask the gateway
 * ourselves. A forged "success" therefore changes nothing, and a forged "fail" cannot cancel a real payment.
 */
export async function processCallback(kind: CallbackKind, body: CallbackBody): Promise<{ transactionId?: string; state: DonationState | "unknown" }> {
  const donation = await Donation.findOne({ transactionId: body.tran_id });
  if (!donation) return { state: "unknown" };
  const useValidation = (kind === "success" || kind === "ipn") && body.val_id;
  const result = useValidation ? await paymentGateway.validate(body.val_id as string) : await paymentGateway.queryByTranId(donation.transactionId);
  const state = await applyGatewayResult(donation, result, { source: kind });
  return { transactionId: donation.transactionId, state };
}

/** Finance admin asks the gateway again (e.g. a notification never arrived). The gateway's answer decides, never the admin's. */
export async function reverifyDonation(id: string, actor: ActorRef) {
  const donation = await Donation.findById(id);
  if (!donation) throw AppError.notFound("Donation not found");
  if (donation.paymentStatus === "REFUNDED") throw AppError.conflict("This donation was refunded");
  if (donation.paymentStatus !== "VERIFIED") {
    const result = await paymentGateway.queryByTranId(donation.transactionId);
    await applyGatewayResult(donation, result, { source: "admin", actor });
  }
  return (await Donation.findById(id)) as Doc;
}

/** Unpaid checkouts that nobody finished. A late VALID confirmation can still verify them (the gateway is the authority). */
export async function expireStalePending(maxAgeMs = PENDING_EXPIRY_MS): Promise<number> {
  const res = await Donation.updateMany(
    { paymentStatus: "PENDING", createdAt: mongoose.trusted({ $lt: new Date(Date.now() - maxAgeMs) }) },
    { $set: { paymentStatus: "FAILED", failureReason: "EXPIRED" } },
  );
  if (res.modifiedCount > 0) await recordAudit({ action: "DONATIONS_EXPIRED", metadata: { count: res.modifiedCount } });
  return res.modifiedCount;
}

/** Public: tells a donor how their payment ended. No personal data, and only for someone who holds the reference. */
export async function getPublicStatus(transactionId: string) {
  const donation = await Donation.findOne({ transactionId });
  if (!donation) throw AppError.notFound("Donation not found");
  const campaign = donation.campaignId ? await Campaign.findById(donation.campaignId) : null;
  return {
    transactionId: donation.transactionId,
    status: donation.paymentStatus,
    amount: donation.amount,
    currency: donation.currency,
    campaign: campaign ? { id: String(campaign._id), title: toLoc(campaign.title) } : null,
    date: donation.verifiedAt ?? donation.createdAt,
  };
}
