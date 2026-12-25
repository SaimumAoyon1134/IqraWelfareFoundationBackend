import { z } from "zod";
import { PAYMENT_METHODS } from "./channel.model";
import { localizedText } from "../../utils/localized";
import { plainText } from "../../utils/validators";

const details = z
  .array(z.object({ label: localizedText(1, 60), value: plainText(1, 120) }).strict())
  .min(1, "At least one detail is required")
  .max(6);

export const methodParams = z.object({ method: z.enum(PAYMENT_METHODS) }).strict();
export const createChannelBody = z.object({ method: z.enum(PAYMENT_METHODS), details }).strict();
export const updateChannelBody = z.object({ details }).strict();
