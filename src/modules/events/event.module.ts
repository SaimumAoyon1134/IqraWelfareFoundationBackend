import mongoose from "mongoose";
import { buildContentModule } from "../content";
import { refsFrom } from "../media/media.refs";
import { toLoc, toLocParagraphs } from "../../utils/localized";
import { truncate } from "../../utils/text";
import { Event } from "./event.model";
import { createEventBody, eventQueries, updateEventBody } from "./event.validation";

// mongoose.trusted: our own date operators must not be neutralised by the global sanitizeFilter.
const timeframeFilter = (timeframe: unknown, now: Date): Record<string, unknown> => {
  switch (timeframe) {
    case "upcoming": return { startDate: mongoose.trusted({ $gt: now }) };
    case "ongoing": return { startDate: mongoose.trusted({ $lte: now }), endDate: mongoose.trusted({ $gte: now }) };
    case "completed": return { endDate: mongoose.trusted({ $lt: now }) };
    default: return {};
  }
};

export const { service: eventService, router: eventRouter } = buildContentModule({
  label: "Event",
  schemas: { create: createEventBody, update: updateEventBody, ...eventQueries },
  config: {
    resource: "events",
    label: "Event",
    model: Event,
    statusField: "status",
    publicKey: "slug",
    slugFrom: (input) => input.title?.en,
    searchFields: ["title.en", "title.bn", "summary.en", "description.en", "location.en", "location.bn"],
    sorts: { startDesc: { startDate: -1 }, startAsc: { startDate: 1 }, newest: { publishedAt: -1 } },
    mediaRefs: refsFrom([{ path: "coverImage", kind: "image" }]),
    defaultSort: "startDesc",
    queryFilter: (q, now) => ({ ...(q.category ? { category: q.category } : {}), ...timeframeFilter(q.timeframe, now) }),
    // A one-day event simply ends when it starts.
    prepareCreate: (input) => ({ endDate: input.endDate ?? input.startDate }),
    // Shaped like the frontend's NewsItem (category "event") plus event-specific fields.
    toPublic: (d) => ({
      id: String(d._id),
      slug: d.slug,
      category: "event",
      eventCategory: d.category.toLowerCase(),
      title: toLoc(d.title),
      excerpt: toLoc(d.summary) ?? { en: truncate(d.description.en, 200), bn: truncate(d.description.bn || d.description.en, 200) },
      body: toLocParagraphs(d.description),
      image: d.coverImage?.url ?? null,
      date: d.publishedAt ?? null,
      eventDate: d.startDate,
      startDate: d.startDate,
      endDate: d.endDate,
      registrationDeadline: d.registrationDeadline ?? null,
      location: toLoc(d.location),
    }),
  },
});
