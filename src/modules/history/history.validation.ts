import { z } from "zod";
import { listQueries } from "../content/content.validation";
import { localizedText } from "../../utils/localized";
import { nonEmptyObject, plainText } from "../../utils/validators";

export const createHistoryBody = z
  .object({
    year: plainText(1, 12).nullable().optional(),
    title: localizedText(3, 200),
    text: localizedText(10, 1000, true),
    displayOrder: z.number().int().min(0).max(10000).optional(),
  })
  .strict();

export const updateHistoryBody = createHistoryBody.partial().refine(nonEmptyObject, "At least one field is required");

export const historyQueries = listQueries(["order", "newest"]);
