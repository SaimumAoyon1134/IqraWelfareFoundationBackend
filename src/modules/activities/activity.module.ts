import { buildContentModule } from "../content";
import { refsFrom } from "../media/media.refs";
import { toLoc, toLocList } from "../../utils/localized";
import { ACTIVITY_ICONS, Activity } from "./activity.model";
import { activityQueries, createActivityBody, updateActivityBody } from "./activity.validation";

export const { service: activityService, router: activityRouter } = buildContentModule({
  label: "Activity",
  schemas: { create: createActivityBody, update: updateActivityBody, ...activityQueries },
  config: {
    resource: "activities",
    label: "Activity",
    model: Activity,
    statusField: "status",
    publicKey: "slug",
    slugFrom: (input) => input.title?.en,
    searchFields: ["title.en", "title.bn", "summary.en", "summary.bn", "location.en"],
    sorts: { newest: { publishedAt: -1 }, oldest: { publishedAt: 1 }, title: { "title.en": 1 }, activityDate: { activityDate: -1 } },
    mediaRefs: refsFrom([{ path: "coverImage", kind: "image" }, { path: "gallery", kind: "image" }]),
    defaultSort: "title",
    queryFilter: (q) => ({ ...(q.category ? { category: q.category } : {}), ...(q.featured !== undefined ? { featuredOnHome: q.featured } : {}) }),
    // Matches the frontend's Activity type (icon, summary, objectives, impact, image).
    toPublic: (d) => ({
      id: String(d._id),
      slug: d.slug,
      category: d.category,
      icon: ACTIVITY_ICONS[d.category],
      title: toLoc(d.title),
      summary: toLoc(d.summary),
      description: toLoc(d.description),
      objectives: toLocList(d.objectives) ?? { en: [], bn: [] },
      impact: toLocList(d.expectedImpact) ?? { en: [], bn: [] },
      image: d.coverImage?.url ?? null,
      gallery: d.gallery.map((g) => g.url),
      location: toLoc(d.location),
      activityDate: d.activityDate ?? null,
      beneficiaries: d.beneficiaries ?? null,
      impactSummary: toLoc(d.impactSummary),
      featuredOnHome: d.featuredOnHome,
    }),
  },
});
