import mongoose, { type HydratedDocument } from "mongoose";
import { MAX_EXPORT_ROWS } from "../../constants/donation";
import { toLoc } from "../../utils/localized";
import { buildPagination, skipFor } from "../../utils/pagination";
import { toCsv } from "../../utils/csv";
import { escapeRegex } from "../../utils/validators";
import { recordAudit, type ActorRef } from "../audit/audit.service";
import { Campaign } from "../campaigns/campaign.model";
import { Project } from "../projects/project.model";
import { Donation, type IDonation } from "./donation.model";
import type { ExportQuery, HistoryQuery, ListDonationsQuery, ReportQuery } from "./donation.validation";

type Doc = HydratedDocument<IDonation>;
const range = (from?: Date, to?: Date) => ({ ...(from && { $gte: from }), ...(to && { $lte: to }) });

/** FULL record including donor details. Only for roles with donations:read. */
export const toAdminDto = (d: Doc) => ({
  id: String(d._id),
  transactionId: d.transactionId,
  donorName: d.donorName,
  donorEmail: d.donorEmail,
  donorPhone: d.donorPhone ?? null,
  amount: d.amount,
  currency: d.currency,
  paymentMethod: d.paymentMethod,
  paymentGateway: d.paymentGateway,
  gatewayChannel: d.gatewayChannel ?? null,
  paymentStatus: d.paymentStatus,
  failureReason: d.failureReason ?? null,
  transactionReference: d.transactionReference ?? null,
  campaignId: d.campaignId ? String(d.campaignId) : null,
  projectId: d.projectId ? String(d.projectId) : null,
  showInPublicHistory: d.showInPublicHistory,
  verifiedAt: d.verifiedAt ?? null,
  createdAt: d.createdAt,
});

// ============================================================ admin
export async function listDonations(q: ListDonationsQuery) {
  const filter: Record<string, unknown> = {};
  if (q.status) filter.paymentStatus = q.status;
  if (q.campaignId) filter.campaignId = q.campaignId;
  if (q.projectId) filter.projectId = q.projectId;
  if (q.from || q.to) filter.createdAt = mongoose.trusted(range(q.from, q.to));
  if (q.search) {
    const re = new RegExp(escapeRegex(q.search), "i");
    filter.$or = [{ transactionId: re }, { donorName: re }, { donorEmail: re }];
  }
  const sort = q.sort === "oldest" ? { createdAt: 1 } : q.sort === "amount" ? { amount: -1, createdAt: -1 } : { createdAt: -1 };
  const [docs, total] = await Promise.all([
    Donation.find(filter as never).sort(sort as never).skip(skipFor(q.page, q.limit)).limit(q.limit),
    Donation.countDocuments(filter as never),
  ]);
  return { items: docs.map(toAdminDto), pagination: buildPagination(q.page, q.limit, total) };
}

export async function getDonation(id: string) {
  const d = await Donation.findById(id);
  return d ? toAdminDto(d) : null;
}

/**
 * Reconciliation: each campaign's and project's STORED total versus the sum of its VERIFIED donations (all time).
 * Any difference means a bug or a manual database edit.
 */
export async function computeDrift() {
  const sumBy = async (field: "campaignId" | "projectId") =>
    new Map<string, { count: number; amount: number }>(
      (await Donation.aggregate([
        { $match: { paymentStatus: "VERIFIED", [field]: { $ne: null } } },
        { $group: { _id: `$${field}`, count: { $sum: 1 }, amount: { $sum: "$amount" } } },
      ])).map((r): [string, { count: number; amount: number }] => [String(r._id), { count: r.count as number, amount: r.amount as number }]),
    );
  const [campaignSums, projectSums, campaigns, projects] = await Promise.all([
    sumBy("campaignId"), sumBy("projectId"), Campaign.find({}).select("title collectedAmount donationCount"), Project.find({}).select("title collectedAmount"),
  ]);
  const drift: { kind: "campaign" | "project"; id: string; title: string; stored: number; computed: number }[] = [];
  for (const c of campaigns) {
    const computed = campaignSums.get(String(c._id)) ?? { count: 0, amount: 0 };
    if (c.collectedAmount !== computed.amount || c.donationCount !== computed.count) drift.push({ kind: "campaign", id: String(c._id), title: c.title.en, stored: c.collectedAmount, computed: computed.amount });
  }
  for (const p of projects) {
    const computed = projectSums.get(String(p._id))?.amount ?? 0;
    if (p.collectedAmount !== computed) drift.push({ kind: "project", id: String(p._id), title: p.title.en, stored: p.collectedAmount, computed });
  }
  return drift;
}

/**
 * Aggregates from the donation records. Also compares each campaign's and project's stored total with the sum of
 * its VERIFIED donations, so any drift (a bug, a manual database edit) is visible.
 */
export async function buildReport(q: ReportQuery) {
  const byStatus = await Donation.aggregate([
    { $match: q.from || q.to ? { createdAt: range(q.from, q.to) } : {} },
    { $group: { _id: "$paymentStatus", count: { $sum: 1 }, amount: { $sum: "$amount" } } },
    { $sort: { _id: 1 } },
  ]);

  const verifiedMatch = { paymentStatus: "VERIFIED", ...(q.from || q.to ? { verifiedAt: range(q.from, q.to) } : {}) };
  const byPeriod = await Donation.aggregate([
    { $match: verifiedMatch },
    { $group: { _id: { $dateToString: { format: q.groupBy === "day" ? "%Y-%m-%d" : "%Y-%m", date: "$verifiedAt", timezone: "Asia/Dhaka" } }, count: { $sum: 1 }, amount: { $sum: "$amount" } } },
    { $sort: { _id: 1 } },
  ]);
  const byCampaignRaw = await Donation.aggregate([
    { $match: { ...verifiedMatch, campaignId: { $ne: null } } },
    { $group: { _id: "$campaignId", count: { $sum: 1 }, amount: { $sum: "$amount" } } },
    { $sort: { amount: -1 } },
  ]);

  const campaigns = await Campaign.find({}).select("title collectedAmount donationCount");
  const titles = new Map(campaigns.map((c) => [String(c._id), c.title.en] as const));
  const byCampaign = byCampaignRaw.map((r) => ({ campaignId: String(r._id), title: titles.get(String(r._id)) ?? null, count: r.count as number, amount: r.amount as number }));

  const drift = await computeDrift();

  const verified = byStatus.find((s) => s._id === "VERIFIED");
  return {
    totals: { verifiedAmount: (verified?.amount as number) ?? 0, verifiedCount: (verified?.count as number) ?? 0 },
    byStatus: byStatus.map((s) => ({ status: s._id as string, count: s.count as number, amount: s.amount as number })),
    byPeriod: byPeriod.map((r) => ({ period: r._id as string, count: r.count as number, amount: r.amount as number })),
    byCampaign,
    reconciliation: { ok: drift.length === 0, drift },
  };
}

export async function exportVerified(q: ExportQuery, actor: ActorRef): Promise<string> {
  const filter: Record<string, unknown> = { paymentStatus: "VERIFIED" };
  if (q.from || q.to) filter.verifiedAt = mongoose.trusted(range(q.from, q.to));
  const docs = await Donation.find(filter as never).sort({ verifiedAt: 1 }).limit(MAX_EXPORT_ROWS);
  await recordAudit({
    action: "DONATION_EXPORTED", actor, targetType: "Donation",
    metadata: { rows: docs.length, from: q.from?.toISOString() ?? null, to: q.to?.toISOString() ?? null },
  });
  return toCsv(
    ["transactionId", "verifiedAt", "amount", "currency", "donorName", "donorEmail", "donorPhone", "campaignId", "projectId", "channel", "reference"],
    docs.map((d) => [d.transactionId, d.verifiedAt, d.amount, d.currency, d.donorName, d.donorEmail, d.donorPhone, d.campaignId ? String(d.campaignId) : "", d.projectId ? String(d.projectId) : "", d.gatewayChannel, d.transactionReference]),
  );
}

// ============================================================ public (no personal data, ever)
/** Only donors who agreed, only VERIFIED, and only amount + date + campaign: never a name, email, phone or reference. */
export async function publicHistory(q: HistoryQuery) {
  const filter: Record<string, unknown> = { paymentStatus: "VERIFIED", showInPublicHistory: true, ...(q.campaignId && { campaignId: q.campaignId }) };
  const [docs, total] = await Promise.all([
    Donation.find(filter as never).sort({ verifiedAt: -1 }).skip(skipFor(q.page, q.limit)).limit(q.limit),
    Donation.countDocuments(filter as never),
  ]);
  const ids = [...new Set(docs.map((d) => d.campaignId).filter(Boolean).map(String))];
  const campaigns = ids.length ? await Campaign.find({ _id: mongoose.trusted({ $in: ids }) }).select("title") : [];
  const titles = new Map(campaigns.map((c) => [String(c._id), toLoc(c.title)] as const));
  return {
    items: docs.map((d) => ({
      id: String(d._id),
      donor: "Anonymous",
      amount: d.amount,
      currency: d.currency,
      date: d.verifiedAt ?? d.createdAt,
      campaign: d.campaignId ? { id: String(d.campaignId), title: titles.get(String(d.campaignId)) ?? null } : null,
    })),
    pagination: buildPagination(q.page, q.limit, total),
  };
}

/** Public totals from verified donations only. */
export async function publicStats() {
  const [row] = await Donation.aggregate([{ $match: { paymentStatus: "VERIFIED" } }, { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } }]);
  return { totalRaised: (row?.total as number) ?? 0, donationCount: (row?.count as number) ?? 0, currency: "BDT" };
}
