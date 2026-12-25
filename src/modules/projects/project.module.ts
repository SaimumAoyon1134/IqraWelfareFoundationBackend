import { buildContentModule } from "../content";
import { refsFrom } from "../media/media.refs";
import { toLoc, toLocList } from "../../utils/localized";
import { AppError } from "../../utils/AppError";
import { Campaign } from "../campaigns/campaign.model";
import { Donation } from "../donations/donation.model";
import { Project } from "./project.model";
import { createProjectBody, projectQueries, updateProjectBody } from "./project.validation";

export const { service: projectService, router: projectRouter } = buildContentModule({
  label: "Project",
  schemas: { create: createProjectBody, update: updateProjectBody, ...projectQueries },
  config: {
    resource: "projects",
    label: "Project",
    model: Project,
    statusField: "publishStatus",
    manageStatusParam: "publishStatus",
    publicKey: "slug",
    slugFrom: (input) => input.title?.en,
    searchFields: ["title.en", "title.bn", "description.en", "location.en"],
    sorts: { newest: { publishedAt: -1 }, oldest: { publishedAt: 1 }, title: { "title.en": 1 } },
    mediaRefs: refsFrom([{ path: "coverImage", kind: "image" }]),
    defaultSort: "newest",
    queryFilter: (q) => ({ ...(q.category ? { category: q.category } : {}), ...(q.status ? { status: q.status } : {}) }),
    // Projects that received donations or are linked to a campaign are part of the financial record: archive them instead.
    beforeDelete: async (doc) => {
      if ((await Donation.exists({ projectId: doc._id })) || (await Campaign.exists({ projectId: doc._id }))) {
        throw AppError.conflict("This project has donations or campaigns and cannot be deleted. Archive it instead");
      }
    },
    toPublic: (d) => ({
      id: String(d._id),
      slug: d.slug,
      title: toLoc(d.title),
      description: toLoc(d.description),
      image: d.coverImage?.url ?? null,
      category: d.category,
      location: toLoc(d.location),
      startDate: d.startDate ?? null,
      expectedEndDate: d.expectedEndDate ?? null,
      status: d.status,
      targetAmount: d.targetAmount,
      collectedAmount: d.collectedAmount,
      fundingPercent: d.targetAmount > 0 ? Math.min(100, Math.round((d.collectedAmount / d.targetAmount) * 100)) : 0,
      beneficiaries: d.beneficiaries ?? null,
      objectives: toLocList(d.objectives) ?? { en: [], bn: [] },
      progress: d.progress,
    }),
  },
});
