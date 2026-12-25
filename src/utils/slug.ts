import mongoose, { type Model } from "mongoose";
import { randomBytes } from "node:crypto";
import { RESERVED_SLUGS, slugify } from "./slugify";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyModel = Model<any>;

export async function slugTaken(model: AnyModel, slug: string, excludeId?: string): Promise<boolean> {
  if (RESERVED_SLUGS.has(slug)) return true;
  return Boolean(await model.exists({ slug, ...(excludeId && { _id: mongoose.trusted({ $ne: excludeId }) }) }));
}

/** "winter-drive", then "winter-drive-2", "-3"... A unique index is the final guard against races. */
export async function uniqueSlug(model: AnyModel, title: string): Promise<string> {
  const base = slugify(title) || `item-${randomBytes(3).toString("hex")}`;
  if (!(await slugTaken(model, base))) return base;
  for (let n = 2; n <= 50; n++) {
    const candidate = `${base}-${n}`;
    if (!(await slugTaken(model, candidate))) return candidate;
  }
  return `${base}-${randomBytes(3).toString("hex")}`;
}
