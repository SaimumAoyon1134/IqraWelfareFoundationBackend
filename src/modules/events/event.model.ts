import { Schema, model } from "mongoose";
import { slugField, workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedPath, type Localized } from "../../utils/localized";
import { imageRefSchema, type ImageRef } from "../../utils/media";

export const EVENT_CATEGORIES = ["COMMUNITY", "EDUCATION", "HEALTH", "FUNDRAISING", "AWARENESS", "OTHER"] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export interface IEvent extends ContentBase {
  slug: string;
  title: Localized;
  summary?: Localized;
  description: Localized;
  coverImage?: ImageRef | null;
  location: Localized;
  startDate: Date;
  endDate: Date;
  registrationDeadline?: Date | null;
  category: EventCategory;
  status: ContentStatus;
}

const schema = new Schema<IEvent>(
  {
    ...slugField,
    title: localizedPath(200),
    summary: localizedPath(300, false),
    description: localizedPath(10000),
    coverImage: { type: imageRefSchema },
    location: localizedPath(200),
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    registrationDeadline: { type: Date },
    category: { type: String, enum: [...EVENT_CATEGORIES], default: "OTHER", required: true },
    ...workflowFields(),
  },
  { timestamps: true, versionKey: false },
);

// Cross-field rules also cover partial updates, because they run on the merged document.
schema.pre("validate", function (next) {
  if (this.startDate && this.endDate && this.endDate < this.startDate) this.invalidate("endDate", "End date must not be before the start date");
  if (this.startDate && this.registrationDeadline && this.registrationDeadline > this.startDate) {
    this.invalidate("registrationDeadline", "Registration deadline must not be after the start date");
  }
  next();
});
schema.index({ status: 1, startDate: -1 });
schema.index({ status: 1, endDate: 1 });

export const Event = model<IEvent>("Event", schema);
