import { Schema, model } from "mongoose";
import { slugField, workflowFields } from "../content/content.model";
import type { ContentBase, ContentStatus } from "../content/content.types";
import { localizedListPath, localizedPath, type Localized, type LocalizedList } from "../../utils/localized";
import { imageRefSchema, type ImageRef } from "../../utils/media";

/** Categories of work (focus areas), not claims of completed programmes. */
export const ACTIVITY_CATEGORIES = [
  "EDUCATION_ASSISTANCE", "MEDICAL_ASSISTANCE", "FOOD_DISTRIBUTION", "POVERTY_ALLEVIATION",
  "DISASTER_RELIEF", "COMMUNITY_DEVELOPMENT", "WINTER_CLOTHING", "SOCIAL_AWARENESS",
] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

/** Icon keys used by the frontend. */
export const ACTIVITY_ICONS: Record<ActivityCategory, string> = {
  EDUCATION_ASSISTANCE: "education", MEDICAL_ASSISTANCE: "medical", FOOD_DISTRIBUTION: "food", POVERTY_ALLEVIATION: "poverty",
  DISASTER_RELIEF: "disaster", COMMUNITY_DEVELOPMENT: "community", WINTER_CLOTHING: "winter", SOCIAL_AWARENESS: "awareness",
};

export interface IActivity extends ContentBase {
  slug: string;
  title: Localized;
  summary: Localized;
  description: Localized;
  category: ActivityCategory;
  coverImage?: ImageRef | null;
  gallery: ImageRef[];
  location?: Localized;
  activityDate?: Date | null;
  /** VERIFIED figure only. Leave empty until confirmed. */
  beneficiaries?: number | null;
  /** VERIFIED description of results. Leave empty until confirmed. */
  impactSummary?: Localized;
  objectives?: LocalizedList;
  /** Aims ("expected impact"), written as intentions, not results. */
  expectedImpact?: LocalizedList;
  featuredOnHome: boolean;
  status: ContentStatus;
}

const schema = new Schema<IActivity>(
  {
    ...slugField,
    title: localizedPath(200),
    summary: localizedPath(300),
    description: localizedPath(10000),
    category: { type: String, enum: [...ACTIVITY_CATEGORIES], required: true },
    coverImage: { type: imageRefSchema },
    gallery: { type: [imageRefSchema], default: [] },
    location: localizedPath(200, false),
    activityDate: { type: Date },
    beneficiaries: { type: Number, min: 0 },
    impactSummary: localizedPath(2000, false),
    objectives: localizedListPath(),
    expectedImpact: localizedListPath(),
    featuredOnHome: { type: Boolean, default: false },
    ...workflowFields(),
  },
  { timestamps: true, versionKey: false },
);
schema.index({ status: 1, category: 1 });
schema.index({ status: 1, featuredOnHome: 1 });

export const Activity = model<IActivity>("Activity", schema);
