import { z } from "zod";
import { NOTICE_CATEGORIES } from "./notice.model";
import { listQueries } from "../content/content.validation";
import { localizedText } from "../../utils/localized";
import { fileRef } from "../../utils/media";
import { dateInput, nonEmptyObject } from "../../utils/validators";

export const createNoticeBody = z
  .object({
    title: localizedText(3, 200),
    description: localizedText(10, 5000, true),
    category: z.enum(NOTICE_CATEGORIES),
    attachment: fileRef.nullable().optional(),
    expiryDate: dateInput.nullable().optional(),
    deadline: dateInput.nullable().optional(),
    pinned: z.boolean().optional(),
  })
  .strict();

export const updateNoticeBody = createNoticeBody.partial().refine(nonEmptyObject, "At least one field is required");

export const noticeQueries = listQueries(["newest", "oldest"], { category: z.enum(NOTICE_CATEGORIES).optional() });
