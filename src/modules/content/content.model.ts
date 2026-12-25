import { Schema, type SchemaDefinition } from "mongoose";
import { CONTENT_STATUSES } from "./content.types";

/** Audit/workflow fields shared by every content schema. */
export const workflowFields = (statusField: "status" | "publishStatus" = "status"): SchemaDefinition => ({
  [statusField]: { type: String, enum: [...CONTENT_STATUSES], default: "DRAFT", required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  publishedAt: { type: Date },
  publishedBy: { type: Schema.Types.ObjectId, ref: "User" },
});

export const slugField: SchemaDefinition = {
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
};
