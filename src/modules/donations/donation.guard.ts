/** Fields of a donation that nothing may change after the record exists. */
export const PROTECTED_DONATION_FIELDS: ReadonlySet<string> = new Set([
  "transactionId", "donorName", "donorEmail", "donorPhone", "amount", "currency",
  "projectId", "campaignId", "paymentGateway", "paymentMethod", "idempotencyKey", "requestFingerprint",
  // (createdAt is deliberately absent: Mongoose adds `$setOnInsert: { createdAt }` to every update, and createdAt is
  //  already immutable through the timestamps feature itself.)
]);

const topLevel = (path: string) => path.split(".")[0] as string;

/**
 * True if an update would touch a protected field (in any operator: $set, $inc, $unset, $rename, ...).
 * Pipeline-style updates cannot be inspected, so they are refused outright.
 */
export function touchesProtectedFields(update: unknown): boolean {
  if (Array.isArray(update)) return true;
  if (!update || typeof update !== "object") return false;
  for (const [key, value] of Object.entries(update as Record<string, unknown>)) {
    if (key.startsWith("$")) {
      if (value && typeof value === "object") {
        for (const field of Object.keys(value as object)) if (PROTECTED_DONATION_FIELDS.has(topLevel(field))) return true;
      }
    } else if (PROTECTED_DONATION_FIELDS.has(topLevel(key))) {
      return true;
    }
  }
  return false;
}
