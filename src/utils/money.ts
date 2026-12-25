/** "500", "500.00", "500.0" -> 500. Anything with a non-zero fraction, a sign, text or exponent -> null. */
export function parseWholeTaka(raw: unknown): number | null {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  const match = /^(\d{1,12})(?:\.0{1,4})?$/.exec(text);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isSafeInteger(n) ? n : null;
}
