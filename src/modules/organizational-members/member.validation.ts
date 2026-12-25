import { z } from "zod";
import { DESIGNATIONS } from "./member.model";
import { listQueries } from "../content/content.validation";
import { localizedText } from "../../utils/localized";
import { imageRef } from "../../utils/media";
import { emailSchema, nonEmptyObject } from "../../utils/validators";

const SOCIAL_HOSTS = {
  facebook: ["facebook.com", "www.facebook.com", "fb.com", "www.fb.com"],
  linkedin: ["linkedin.com", "www.linkedin.com"],
  x: ["x.com", "www.x.com", "twitter.com", "www.twitter.com"],
  youtube: ["youtube.com", "www.youtube.com"],
  instagram: ["instagram.com", "www.instagram.com"],
} as const;

/** https link on the expected site only: blocks javascript:, data: and look-alike domains. */
const socialUrl = (network: keyof typeof SOCIAL_HOSTS) =>
  z
    .string()
    .trim()
    .max(300)
    .refine((v) => {
      try {
        const u = new URL(v);
        return u.protocol === "https:" && (SOCIAL_HOSTS[network] as readonly string[]).includes(u.hostname.toLowerCase());
      } catch {
        return false;
      }
    }, `Must be an https link to ${network}`);

const socialLinks = z
  .object({
    facebook: socialUrl("facebook").optional(),
    linkedin: socialUrl("linkedin").optional(),
    x: socialUrl("x").optional(),
    youtube: socialUrl("youtube").optional(),
    instagram: socialUrl("instagram").optional(),
  })
  .strict();

// Real names only: this API never invents organisation members.
export const createMemberBody = z
  .object({
    name: localizedText(2, 100),
    designation: z.enum(DESIGNATIONS),
    biography: localizedText(10, 2000, true).optional(),
    profileImage: imageRef.nullable().optional(),
    email: emailSchema.nullable().optional(),
    phone: z.string().trim().regex(/^\+?[0-9\s-]{7,16}$/, "Invalid phone number").nullable().optional(),
    socialLinks: socialLinks.optional(),
    displayOrder: z.number().int().min(0).max(10000).optional(),
  })
  .strict();

export const updateMemberBody = createMemberBody.partial().refine(nonEmptyObject, "At least one field is required");

export const memberQueries = listQueries(["order", "newest", "name"], { designation: z.enum(DESIGNATIONS).optional() });
