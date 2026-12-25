import { describe, expect, it } from "vitest";
import { dhakaDay, lastDhakaDays, trendPercent } from "../src/utils/stats";

describe("trendPercent", () => {
  it("is the rounded percent change, and null when there is nothing to compare", () => {
    expect(trendPercent(800, 1000)).toBe(-20);
    expect(trendPercent(1500, 1000)).toBe(50);
    expect(trendPercent(1000, 1000)).toBe(0);
    expect(trendPercent(100, 0)).toBeNull();
    expect(trendPercent(0, 0)).toBeNull();
  });
});

describe("Bangladesh calendar days", () => {
  it("uses Dhaka time (UTC+6), not UTC", () => {
    expect(dhakaDay(new Date("2026-01-02T20:00:00Z"))).toBe("2026-01-03"); // already the next day in Dhaka
    expect(dhakaDay(new Date("2026-01-02T17:59:00Z"))).toBe("2026-01-02");
  });
  it("lists consecutive days, oldest first, ending today", () => {
    expect(lastDhakaDays(3, new Date("2026-01-02T20:00:00Z"))).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    expect(lastDhakaDays(30)).toHaveLength(30);
    expect(new Set(lastDhakaDays(30)).size).toBe(30);
  });
});
