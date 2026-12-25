import mongoose from "mongoose";
import { AppError } from "../../utils/AppError";
import { toLoc } from "../../utils/localized";
import { buildContentModule } from "../content";
import { Donation } from "../donations/donation.model";
import { refsFrom } from "../media/media.refs";
import { Project } from "../projects/project.model";
import { Campaign } from "./campaign.model";
import { campaignQueries, createCampaignBody, updateCampaignBody } from "./campaign.validation";

/** "Open" = started and not yet ended. */
const openFilter = (open: unknown, now: Date): Record<string, unknown> => {
  if (open === true) {
    return { startDate: mongoose.trusted({ $lte: now }), $or: [{ endDate: null }, { endDate: mongoose.trusted({ $gte: now }) }] };
  }
  if (open === false) return { $or: [{ startDate: mongoose.trusted({ $gt: now }) }, { endDate: mongoose.trusted({ $lt: now }) }] };
  return {};
};

export const { service: campaignService, router: campaignRouter } = buildContentModule({
  label: "Campaign",
  schemas: { create: createCampaignBody, update: updateCampaignBody, ...campaignQueries },
  config: {
    resource: "campaigns",
    label: "Campaign",
    model: Campaign,
    statusField: "status",
    publicKey: "id",
    slugFrom: (input) => input.title?.en,
    searchFields: ["title.en", "title.bn", "description.en"],
    sorts: { newest: { publishedAt: -1 }, oldest: { publishedAt: 1 }, title: { "title.en": 1 }, endDate: { endDate: 1 } },
    defaultSort: "newest",
    mediaRefs: refsFrom([{ path: "coverImage", kind: "image" }]),
    queryFilter: (q, now) => openFilter(q.open, now),
    beforeSave: async (data) => {
      if (data.projectId && !(await Project.exists({ _id: data.projectId }))) {
        throw new AppError(422, "The selected project does not exist", [{ field: "projectId", message: "Unknown project" }]);
      }
    },
    // A campaign that has received payments is part of the financial record: archive it instead.
    beforeDelete: async (doc) => {
      if (await Donation.exists({ campaignId: doc._id })) throw AppError.conflict("This campaign has donations and cannot be deleted. Archive it instead");
    },
    // Matches the frontend's Campaign type (goal, raised, image) plus the derived fields.
    toPublic: (d) => {
      const now = Date.now();
      return {
        id: String(d._id),
        slug: d.slug,
        title: toLoc(d.title),
        description: toLoc(d.description),
        image: d.coverImage?.url ?? null,
        goal: d.targetAmount,
        raised: d.collectedAmount,
        fundingPercent: Math.min(100, Math.round((d.collectedAmount / d.targetAmount) * 100)),
        donationCount: d.donationCount,
        startDate: d.startDate,
        endDate: d.endDate ?? null,
        isOpen: d.startDate.getTime() <= now && (!d.endDate || d.endDate.getTime() >= now),
        projectId: d.projectId ? String(d.projectId) : null,
      };
    },
  },
});
