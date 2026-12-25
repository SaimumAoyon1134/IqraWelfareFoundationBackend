import { Schema, model } from "mongoose";
import { workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedPath, type Localized } from "../../utils/localized";

/** One milestone on the "History and Background" timeline. */
export interface IHistory extends ContentBase {
  /** Free text such as "2019"; leave empty until the date is confirmed. */
  year?: string | null;
  title: Localized;
  text: Localized;
  displayOrder: number;
  status: ContentStatus;
}

const schema = new Schema<IHistory>(
  {
    year: { type: String, trim: true, maxlength: 12 },
    title: localizedPath(200),
    text: localizedPath(1000),
    displayOrder: { type: Number, default: 100, min: 0, max: 10000 },
    ...workflowFields(),
  },
  { timestamps: true, versionKey: false },
);
schema.index({ status: 1, displayOrder: 1 });

export const History = model<IHistory>("History", schema);
