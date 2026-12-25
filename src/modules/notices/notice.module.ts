import mongoose from "mongoose";
import { buildContentModule } from "../content";
import { refsFrom } from "../media/media.refs";
import { toLoc } from "../../utils/localized";
import { Notice } from "./notice.model";
import { createNoticeBody, noticeQueries, updateNoticeBody } from "./notice.validation";

export const { service: noticeService, router: noticeRouter } = buildContentModule({
  label: "Notice",
  schemas: { create: createNoticeBody, update: updateNoticeBody, ...noticeQueries },
  config: {
    resource: "notices",
    label: "Notice",
    model: Notice,
    statusField: "status",
    publicKey: "id",
    searchFields: ["title.en", "title.bn", "description.en", "description.bn"],
    // Pinned notices first, then newest.
    sorts: { newest: { pinned: -1, publishedAt: -1 }, oldest: { pinned: -1, publishedAt: 1 } },
    mediaRefs: refsFrom([{ path: "attachment", kind: "raw" }]),
    defaultSort: "newest",
    // Expired notices vanish from the public site. `expiryDate: null` matches "no expiry" (missing or null).
    publicBaseFilter: (now) => ({ $or: [{ expiryDate: null }, { expiryDate: mongoose.trusted({ $gt: now }) }] }),
    queryFilter: (q) => (q.category ? { category: q.category } : {}),
    // Matches the frontend's Notice type (type, summary, date, deadline, pinned, attachment).
    toPublic: (d) => ({
      id: String(d._id),
      type: d.category.toLowerCase(),
      title: toLoc(d.title),
      summary: toLoc(d.description),
      date: d.publishedAt ?? null,
      deadline: d.deadline ?? null,
      expiryDate: d.expiryDate ?? null,
      pinned: d.pinned,
      attachment: d.attachment ? { url: d.attachment.url } : null,
    }),
  },
});
