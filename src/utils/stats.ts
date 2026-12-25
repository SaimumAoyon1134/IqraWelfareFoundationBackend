/** Percent change from `previous` to `current`, rounded. Null when there is nothing to compare with. */
export const trendPercent = (current: number, previous: number): number | null =>
  previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;

const DHAKA_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" });

/** "2026-12-16" for the calendar day in Bangladesh. */
export const dhakaDay = (d: Date): string => DHAKA_DAY.format(d);

/** The last `n` calendar days (Bangladesh time), oldest first, ending today. */
export function lastDhakaDays(n: number, now: Date = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => dhakaDay(new Date(now.getTime() - (n - 1 - i) * 86_400_000)));
}
