import type { Types } from "mongoose";

export const CONTENT_STATUSES = ["DRAFT", "PENDING_REVIEW", "PUBLISHED", "ARCHIVED"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

/** Resources that use the shared publishing workflow. Each is also the prefix of its permissions. */
export type ContentResource =
  | "news" | "events" | "activities" | "projects" | "notices" | "members" | "history" | "gallery" | "videos" | "campaigns";

export type ContentAction = "submit" | "publish" | "unpublish" | "archive" | "reject";

/**
 * DRAFT --submit--> PENDING_REVIEW --publish--> PUBLISHED --unpublish--> DRAFT
 * Anything can be archived; ARCHIVED can be re-published. `permission` is the `<resource>:<permission>` needed.
 */
export const CONTENT_TRANSITIONS: Record<ContentAction, { from: ContentStatus[]; to: ContentStatus; permission: "update" | "publish" }> = {
  submit: { from: ["DRAFT"], to: "PENDING_REVIEW", permission: "update" },
  reject: { from: ["PENDING_REVIEW"], to: "DRAFT", permission: "publish" },
  publish: { from: ["DRAFT", "PENDING_REVIEW", "ARCHIVED"], to: "PUBLISHED", permission: "publish" },
  unpublish: { from: ["PUBLISHED"], to: "DRAFT", permission: "publish" },
  archive: { from: ["DRAFT", "PENDING_REVIEW", "PUBLISHED"], to: "ARCHIVED", permission: "publish" },
};

/** Fields every content document carries. */
export interface ContentBase {
  slug?: string;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  publishedAt?: Date;
  publishedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
