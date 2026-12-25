import mongoose, { type Model } from "mongoose";
import type { Permission } from "../../constants/permissions";
import { toLoc } from "../../utils/localized";
import { lastDhakaDays, trendPercent } from "../../utils/stats";
import { Activity } from "../activities/activity.model";
import { listAuditLogs } from "../audit/audit.service";
import type { AuthUser } from "../auth/auth.types";
import { Campaign } from "../campaigns/campaign.model";
import { Donation } from "../donations/donation.model";
import { computeDrift } from "../donations/donation.queries";
import { Event } from "../events/event.model";
import { GalleryItem } from "../gallery/gallery.model";
import { News } from "../news/news.model";
import { Notice } from "../notices/notice.model";
import { Project } from "../projects/project.model";
import { User } from "../users/user.model";
import { Video } from "../videos/video.model";

const DAY = 86_400_000;
const ZERO = { DRAFT: 0, PENDING_REVIEW: 0, PUBLISHED: 0, ARCHIVED: 0 };

/** Counts per publication status in ONE aggregation. */
async function statusCounts(model: Model<any>, field: "status" | "publishStatus" = "status") { // eslint-disable-line @typescript-eslint/no-explicit-any
  const rows: { _id: keyof typeof ZERO; n: number }[] = await model.aggregate([{ $group: { _id: `$${field}`, n: { $sum: 1 } } }]);
  const c = { ...ZERO };
  for (const r of rows) if (r._id in c) c[r._id] = r.n;
  return { published: c.PUBLISHED, pendingReview: c.PENDING_REVIEW, draft: c.DRAFT, archived: c.ARCHIVED, total: c.DRAFT + c.PENDING_REVIEW + c.PUBLISHED + c.ARCHIVED };
}

/** Sum and count of VERIFIED donations, optionally within a verification-time window. The only source of any money figure here. */
async function verifiedWindow(from?: Date, to?: Date) {
  const match: Record<string, unknown> = { paymentStatus: "VERIFIED" };
  if (from || to) match.verifiedAt = { ...(from && { $gte: from }), ...(to && { $lt: to }) };
  const [row] = await Donation.aggregate([{ $match: match }, { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } }]);
  return { amount: (row?.amount as number) ?? 0, count: (row?.count as number) ?? 0 };
}

// ============================================================ overview (each section only for roles allowed to see it)
export async function getOverview(actor: AuthUser) {
  const can = (p: Permission) => actor.permissions.includes(p);
  const now = new Date();
  const content: Record<string, unknown> = {};
  const jobs: Promise<unknown>[] = [];
  const addContent = (key: string, permission: Permission, compute: () => Promise<unknown>) => {
    if (can(permission)) jobs.push(compute().then((v) => { content[key] = v; }));
  };

  addContent("news", "news:read", () => statusCounts(News));
  addContent("events", "events:read", async () => ({
    ...(await statusCounts(Event)),
    upcoming: await Event.countDocuments({ status: "PUBLISHED", startDate: mongoose.trusted({ $gt: now }) }),
  }));
  addContent("activities", "activities:read", () => statusCounts(Activity));
  addContent("projects", "projects:read", async () => ({
    ...(await statusCounts(Project, "publishStatus")),
    ongoing: await Project.countDocuments({ publishStatus: "PUBLISHED", status: "ONGOING" }),
  }));
  addContent("gallery", "gallery:read", () => statusCounts(GalleryItem));
  addContent("videos", "videos:read", () => statusCounts(Video));
  addContent("notices", "notices:read", () => statusCounts(Notice));

  const result: Record<string, unknown> = { generatedAt: now.toISOString(), content };

  if (can("donations:read")) {
    jobs.push(
      (async () => {
        const [total, recent, pending] = await Promise.all([
          verifiedWindow(),
          verifiedWindow(new Date(now.getTime() - 30 * DAY)),
          Donation.aggregate([{ $match: { paymentStatus: "PENDING" } }, { $group: { _id: null, count: { $sum: 1 } } }]),
        ]);
        result.donations = { verifiedAmount: total.amount, verifiedCount: total.count, last30Days: recent, pendingCount: (pending[0]?.count as number) ?? 0, currency: "BDT" };
      })(),
    );
  }
  if (can("users:manage")) {
    jobs.push(
      User.aggregate([{ $group: { _id: { role: "$role", active: "$isActive" }, n: { $sum: 1 } } }]).then((rows: { _id: { role: string; active: boolean }; n: number }[]) => {
        const byRole = new Map<string, number>();
        let active = 0;
        let total = 0;
        for (const r of rows) {
          total += r.n;
          if (r._id.active) active += r.n;
          byRole.set(r._id.role, (byRole.get(r._id.role) ?? 0) + r.n);
        }
        result.administrators = { total, active, inactive: total - active, byRole: [...byRole].map(([role, count]) => ({ role, count })) };
      }),
    );
  }
  if (can("audit:read")) {
    jobs.push(listAuditLogs({ page: 1, limit: 10 }).then(({ logs }) => { result.recentActivity = logs; }));
  }

  await Promise.all(jobs);
  result.sections = Object.keys(result).filter((k) => k !== "generatedAt");
  return result;
}

// ============================================================ recent items
export async function recentNews(limit: number) {
  const docs = await News.find().sort({ updatedAt: -1 }).limit(limit);
  return docs.map((d) => ({
    id: String(d._id), title: toLoc(d.title), category: d.category.toLowerCase(), status: d.status, author: d.author,
    createdBy: String(d.createdBy), createdAt: d.createdAt, updatedAt: d.updatedAt, publishedAt: d.publishedAt ?? null,
  }));
}

export async function recentEvents(limit: number) {
  const docs = await Event.find().sort({ updatedAt: -1 }).limit(limit);
  return docs.map((d) => ({
    id: String(d._id), title: toLoc(d.title), category: d.category.toLowerCase(), status: d.status, startDate: d.startDate, endDate: d.endDate,
    createdBy: String(d.createdBy), createdAt: d.createdAt, updatedAt: d.updatedAt, publishedAt: d.publishedAt ?? null,
  }));
}

export async function recentNotices(limit: number) {
  const docs = await Notice.find().sort({ updatedAt: -1 }).limit(limit);
  return docs.map((d) => ({
    id: String(d._id), title: toLoc(d.title), category: d.category.toLowerCase(), status: d.status, pinned: d.pinned,
    deadline: d.deadline ?? null, expiryDate: d.expiryDate ?? null, createdBy: String(d.createdBy),
    createdAt: d.createdAt, updatedAt: d.updatedAt, publishedAt: d.publishedAt ?? null,
  }));
}

// ============================================================ pending approvals (items waiting for a publisher)
interface ApprovalSource { resource: string; model: Model<any>; field: "status" | "publishStatus"; read: Permission; publish: Permission } // eslint-disable-line @typescript-eslint/no-explicit-any
const APPROVAL_SOURCES: ApprovalSource[] = [
  { resource: "news", model: News, field: "status", read: "news:read", publish: "news:publish" },
  { resource: "events", model: Event, field: "status", read: "events:read", publish: "events:publish" },
  { resource: "activities", model: Activity, field: "status", read: "activities:read", publish: "activities:publish" },
  { resource: "projects", model: Project, field: "publishStatus", read: "projects:read", publish: "projects:publish" },
  { resource: "notices", model: Notice, field: "status", read: "notices:read", publish: "notices:publish" },
  { resource: "gallery", model: GalleryItem, field: "status", read: "gallery:read", publish: "gallery:publish" },
  { resource: "videos", model: Video, field: "status", read: "videos:read", publish: "videos:publish" },
  { resource: "campaigns", model: Campaign, field: "status", read: "campaigns:read", publish: "campaigns:publish" },
];

/**
 * Everything waiting for review that the caller may read, newest first, plus per-type counts.
 * `canApprove` tells the screen whether THIS person may publish it: the server still enforces that on the action itself.
 */
export async function pendingApprovals(actor: AuthUser, limit: number) {
  const can = (p: Permission) => actor.permissions.includes(p);
  const sources = APPROVAL_SOURCES.filter((s) => can(s.read));
  const perSource = await Promise.all(
    sources.map(async (s) => {
      const filter = { [s.field]: "PENDING_REVIEW" };
      const [count, docs] = await Promise.all([
        s.model.countDocuments(filter),
        s.model.find(filter).sort({ updatedAt: -1 }).limit(limit).select("title createdBy updatedAt"),
      ]);
      return { s, count: count as number, docs: docs as { _id: unknown; title: { en: string; bn?: string }; createdBy?: unknown; updatedAt: Date }[] };
    }),
  );
  const creatorIds = [...new Set(perSource.flatMap((p) => p.docs.map((d) => String(d.createdBy ?? ""))).filter(Boolean))];
  const users = creatorIds.length ? await User.find({ _id: mongoose.trusted({ $in: creatorIds }) }).select("name") : [];
  const names = new Map(users.map((u) => [String(u._id), u.name] as const));

  const items = perSource
    .flatMap(({ s, docs }) =>
      docs.map((d) => ({
        resource: s.resource, id: String(d._id), title: toLoc(d.title), submittedBy: names.get(String(d.createdBy)) ?? null,
        updatedAt: d.updatedAt, canApprove: can(s.publish),
      })),
    )
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, limit);
  const counts = Object.fromEntries(perSource.filter((p) => p.count > 0).map((p) => [p.s.resource, p.count]));
  return { total: perSource.reduce((sum, p) => sum + p.count, 0), counts, items };
}

// ============================================================ donations (finance only): VERIFIED records only
export async function donationsSummary() {
  const now = new Date();
  const d30 = new Date(now.getTime() - 30 * DAY);
  const d60 = new Date(now.getTime() - 60 * DAY);
  const dayAgo = new Date(now.getTime() - DAY);
  const days = lastDhakaDays(30, now);

  const [all, last30, previous30, pendingRow, stale, failed30, timelineRows, topRows, drift] = await Promise.all([
    verifiedWindow(),
    verifiedWindow(d30),
    verifiedWindow(d60, d30),
    Donation.aggregate([{ $match: { paymentStatus: "PENDING" } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$amount" } } }]),
    Donation.countDocuments({ paymentStatus: "PENDING", createdAt: mongoose.trusted({ $lt: dayAgo }) }),
    Donation.countDocuments({ paymentStatus: "FAILED", updatedAt: mongoose.trusted({ $gte: d30 }) }),
    Donation.aggregate([
      { $match: { paymentStatus: "VERIFIED", verifiedAt: { $gte: new Date(now.getTime() - 31 * DAY) } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$verifiedAt", timezone: "Asia/Dhaka" } }, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    Donation.aggregate([
      { $match: { paymentStatus: "VERIFIED", campaignId: { $ne: null } } },
      { $group: { _id: "$campaignId", amount: { $sum: "$amount" }, count: { $sum: 1 } } },
      { $sort: { amount: -1 } },
      { $limit: 5 },
    ]),
    computeDrift(),
  ]);

  const byDay = new Map<string, { amount: number; count: number }>(timelineRows.map((r): [string, { amount: number; count: number }] => [r._id as string, { amount: r.amount as number, count: r.count as number }]));
  const campaigns = topRows.length ? await Campaign.find({ _id: mongoose.trusted({ $in: topRows.map((r) => r._id) }) }).select("title") : [];
  const titles = new Map(campaigns.map((c) => [String(c._id), toLoc(c.title)] as const));

  return {
    currency: "BDT",
    verified: { amount: all.amount, count: all.count, average: all.count ? Math.round(all.amount / all.count) : 0 },
    last30Days: last30,
    previous30Days: previous30,
    trendPercent: trendPercent(last30.amount, previous30.amount),
    pending: { count: (pendingRow[0]?.count as number) ?? 0, amount: (pendingRow[0]?.amount as number) ?? 0, olderThan24h: stale },
    failedLast30Days: failed30,
    timeline: days.map((date) => ({ date, amount: byDay.get(date)?.amount ?? 0, count: byDay.get(date)?.count ?? 0 })),
    topCampaigns: topRows.map((r) => ({ campaignId: String(r._id), title: titles.get(String(r._id)) ?? null, amount: r.amount as number, count: r.count as number })),
    reconciliation: { ok: drift.length === 0, driftCount: drift.length },
  };
}

// ============================================================ projects and activities
export async function projectsSummary() {
  const [byStatus, totals, unpublished, ongoing] = await Promise.all([
    Project.aggregate([{ $match: { publishStatus: "PUBLISHED" } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    Project.aggregate([{ $match: { publishStatus: "PUBLISHED" } }, { $group: { _id: null, targetAmount: { $sum: "$targetAmount" }, collectedAmount: { $sum: "$collectedAmount" }, beneficiaries: { $sum: { $ifNull: ["$beneficiaries", 0] } } } }]),
    Project.countDocuments({ publishStatus: mongoose.trusted({ $in: ["DRAFT", "PENDING_REVIEW"] }) }),
    Project.find({ publishStatus: "PUBLISHED", status: "ONGOING" }).sort({ updatedAt: -1 }).limit(5),
  ]);
  const t = totals[0] as { targetAmount: number; collectedAmount: number; beneficiaries: number } | undefined;
  return {
    currency: "BDT",
    byStatus: byStatus.map((r) => ({ status: r._id as string, count: r.count as number })),
    totals: { targetAmount: t?.targetAmount ?? 0, collectedAmount: t?.collectedAmount ?? 0, beneficiaries: t?.beneficiaries ?? 0 },
    unpublished,
    ongoing: ongoing.map((p) => ({
      id: String(p._id), slug: p.slug, title: toLoc(p.title), progress: p.progress, collectedAmount: p.collectedAmount, targetAmount: p.targetAmount,
      fundingPercent: p.targetAmount > 0 ? Math.min(100, Math.round((p.collectedAmount / p.targetAmount) * 100)) : 0, expectedEndDate: p.expectedEndDate ?? null,
    })),
  };
}

export async function activitiesSummary() {
  const [counts, byCategory, total, featured, recent] = await Promise.all([
    statusCounts(Activity),
    Activity.aggregate([{ $match: { status: "PUBLISHED" } }, { $group: { _id: "$category", count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    Activity.aggregate([{ $match: { status: "PUBLISHED" } }, { $group: { _id: null, beneficiaries: { $sum: { $ifNull: ["$beneficiaries", 0] } } } }]),
    Activity.countDocuments({ status: "PUBLISHED", featuredOnHome: true }),
    Activity.find({ status: "PUBLISHED" }).sort({ publishedAt: -1 }).limit(5),
  ]);
  return {
    ...counts,
    featuredOnHome: featured,
    beneficiariesTotal: (total[0]?.beneficiaries as number) ?? 0,
    byCategory: byCategory.map((r) => ({ category: r._id as string, count: r.count as number })),
    recent: recent.map((a) => ({ id: String(a._id), slug: a.slug, title: toLoc(a.title), category: a.category, beneficiaries: a.beneficiaries ?? null, publishedAt: a.publishedAt ?? null })),
  };
}

// ============================================================ public impact counters (home page)
/**
 * Public. Built only from PUBLISHED records, so nothing here is invented:
 *  - peopleHelped: sum of `beneficiaries` on published activities (figures staff confirmed; people may overlap between activities)
 *  - projects: published projects
 *  - campaigns: published campaigns that reached their goal
 * There is no volunteer data in the system yet, so volunteers is not reported (the frontend hides it).
 */
export async function publicImpact() {
  const [people, projects, successful, raised] = await Promise.all([
    Activity.aggregate([{ $match: { status: "PUBLISHED", beneficiaries: { $ne: null } } }, { $group: { _id: null, total: { $sum: "$beneficiaries" } } }]),
    Project.countDocuments({ publishStatus: "PUBLISHED" }),
    Campaign.aggregate([{ $match: { status: "PUBLISHED", $expr: { $gte: ["$collectedAmount", "$targetAmount"] } } }, { $count: "n" }]),
    verifiedWindow(),
  ]);
  return {
    verified: true,
    stats: [
      { key: "peopleHelped", value: (people[0]?.total as number) ?? 0 },
      { key: "projects", value: projects },
      { key: "campaigns", value: (successful[0]?.n as number) ?? 0 },
    ],
    totals: { raised: raised.amount, donations: raised.count, currency: "BDT" },
  };
}
