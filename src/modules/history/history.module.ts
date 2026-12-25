import { buildContentModule } from "../content";
import { toLoc } from "../../utils/localized";
import { History } from "./history.model";
import { createHistoryBody, historyQueries, updateHistoryBody } from "./history.validation";

export const { service: historyService, router: historyRouter } = buildContentModule({
  label: "History milestone",
  schemas: { create: createHistoryBody, update: updateHistoryBody, ...historyQueries },
  config: {
    resource: "history",
    label: "History milestone",
    model: History,
    statusField: "status",
    publicKey: "id",
    searchFields: ["title.en", "title.bn", "text.en"],
    sorts: { order: { displayOrder: 1, createdAt: 1 }, newest: { createdAt: -1 } },
    defaultSort: "order",
    toPublic: (d) => ({ id: String(d._id), year: d.year || null, title: toLoc(d.title), text: toLoc(d.text) }),
  },
});
