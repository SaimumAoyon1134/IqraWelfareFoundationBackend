import { z } from "zod";
import { containsHtml, normalizeText } from "./text";

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
export const emailSchema = z.string().trim().toLowerCase().email().max(254);

/** Escapes user text for use inside a RegExp (prevents regex injection / ReDoS via search boxes). */
export const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---- plain-text and date helpers ----

/**
 * Plain text only: control characters removed, whitespace trimmed, and anything that looks like HTML
 * rejected, so stored content can never carry markup or script into a page that renders it unescaped.
 */
export const plainText = (min: number, max: number, multiline = false) =>
  z
    .string()
    .transform((v) => normalizeText(v, multiline))
    .pipe(
      z
        .string()
        .min(min, min > 0 ? "Required" : undefined)
        .max(max, `Must be at most ${max} characters`)
        .refine((v) => !containsHtml(v), "HTML is not allowed; use plain text"),
    );

/** ISO date or date-time string -> Date. */
export const dateInput = z
  .string()
  .refine((v) => /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v)), "Invalid date")
  .transform((v) => new Date(v));

export const nonEmptyObject = (v: object): boolean => Object.keys(v).length > 0;
