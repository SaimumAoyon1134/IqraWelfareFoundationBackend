import { Schema, model } from "mongoose";
import { slugField, workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedListPath, localizedPath, type Localized, type LocalizedList } from "../../utils/localized";
import { imageRefSchema, type ImageRef } from "../../utils/media";

export const PROJECT_STATUSES = ["PLANNING", "ONGOING", "COMPLETED", "SUSPENDED", "CANCELLED"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_CATEGORIES = [
  "EDUCATION", "HEALTH", "FOOD", "LIVELIHOOD", "DISASTER_RELIEF", "COMMUNITY", "AWARENESS", "OTHER",
] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];

export interface IProject extends ContentBase {
  slug: string;
  title: Localized;
  description: Localized;
  coverImage?: ImageRef | null;
  category: ProjectCategory;
  location?: Localized;
  startDate?: Date | null;
  expectedEndDate?: Date | null;
  /** Operational status of the project itself (not publication). */
  status: ProjectStatus;
  /** Publication workflow: DRAFT / PENDING_REVIEW / PUBLISHED / ARCHIVED. */
  publishStatus: ContentStatus;
  /** Fundraising goal in whole BDT. */
  targetAmount: number;
  /** SERVER-MANAGED. Computed from VERIFIED donations (Phase 5); never accepted from a client. */
  collectedAmount: number;
  beneficiaries?: number | null;
  objectives?: LocalizedList;
  /** Work completion, 0 to 100. */
  progress: number;
}

const schema = new Schema<IProject>(
  {
    ...slugField,
    title: localizedPath(200),
    description: localizedPath(10000),
    coverImage: { type: imageRefSchema },
    category: { type: String, enum: [...PROJECT_CATEGORIES], default: "OTHER", required: true },
    location: localizedPath(200, false),
    startDate: { type: Date },
    expectedEndDate: { type: Date },
    status: { type: String, enum: [...PROJECT_STATUSES], default: "PLANNING", required: true },
    targetAmount: { type: Number, min: 0, default: 0, validate: Number.isInteger },
    collectedAmount: { type: Number, min: 0, default: 0, validate: Number.isInteger },
    beneficiaries: { type: Number, min: 0 },
    objectives: localizedListPath(),
    progress: { type: Number, min: 0, max: 100, default: 0, validate: Number.isInteger },
    ...workflowFields("publishStatus"),
  },
  { timestamps: true, versionKey: false },
);
schema.pre("validate", function (next) {
  if (this.startDate && this.expectedEndDate && this.expectedEndDate < this.startDate) {
    this.invalidate("expectedEndDate", "Expected end date must not be before the start date");
  }
  next();
});
schema.index({ publishStatus: 1, status: 1, publishedAt: -1 });

export const Project = model<IProject>("Project", schema);
