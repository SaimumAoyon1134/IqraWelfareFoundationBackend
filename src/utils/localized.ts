import { Schema } from "mongoose";
import { z } from "zod";
import { plainText } from "./validators";
import { toParagraphs } from "./text";

/** Public-facing text in both site languages. English is required, Bangla optional. */
export interface Localized { en: string; bn?: string | undefined }
export interface LocalizedList { en: string[]; bn?: string[] | undefined }

// ---- request validation ----
export const localizedText = (min: number, max: number, multiline = false) =>
  z.object({ en: plainText(min, max, multiline), bn: plainText(0, max, multiline).optional() }).strict();

export const localizedList = (maxItems: number, maxLen: number) =>
  z
    .object({
      en: z.array(plainText(1, maxLen)).max(maxItems),
      bn: z.array(plainText(1, maxLen)).max(maxItems).optional(),
    })
    .strict();

// ---- Mongoose paths ----
const localizedSchema = (maxlength: number) =>
  new Schema(
    { en: { type: String, required: true, trim: true, maxlength }, bn: { type: String, trim: true, maxlength } },
    { _id: false },
  );

export const localizedPath = (maxlength: number, required = true) => ({ type: localizedSchema(maxlength), required });

export const localizedListPath = () => ({
  type: new Schema({ en: { type: [String], default: [] }, bn: { type: [String], default: undefined } }, { _id: false }),
});

// ---- response mapping ----
/** The frontend contract has both languages always present: Bangla falls back to English. */
export const toLoc = (l?: Localized | null) => (l ? { en: l.en, bn: l.bn || l.en } : null);
export const toLocParagraphs = (l?: Localized | null) => (l ? { en: toParagraphs(l.en), bn: toParagraphs(l.bn || l.en) } : null);
export const toLocList = (l?: LocalizedList | null) => (l ? { en: [...l.en], bn: l.bn && l.bn.length > 0 ? [...l.bn] : [...l.en] } : null);
