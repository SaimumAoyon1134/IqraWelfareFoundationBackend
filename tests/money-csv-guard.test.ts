import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "../src/utils/csv";
import { parseWholeTaka } from "../src/utils/money";
import { touchesProtectedFields } from "../src/modules/donations/donation.guard";

describe("parseWholeTaka", () => {
  it("accepts whole amounts, with or without .00", () => {
    expect(parseWholeTaka("500")).toBe(500);
    expect(parseWholeTaka("500.00")).toBe(500);
    expect(parseWholeTaka(" 1000.0 ")).toBe(1000);
    expect(parseWholeTaka(250)).toBe(250);
  });
  it("refuses fractions, signs, text, exponents and empties", () => {
    for (const bad of ["500.50", "500.01", "-500", "+500", "5e2", "abc", "", " ", "500.", ".5", "1,000", null, undefined, {}, "9".repeat(20)]) {
      expect(parseWholeTaka(bad)).toBeNull();
    }
  });
});

describe("CSV output", () => {
  it("neutralises spreadsheet formulas", () => {
    for (const evil of ["=HYPERLINK(\"http://evil\")", "+1+1", "-2+3", "@SUM(A1)", "\t=1", "\r=1"]) {
      expect(csvCell(evil).startsWith("'") || csvCell(evil).startsWith('"\'')).toBe(true);
    }
  });
  it("quotes commas and quotes, flattens line breaks, and leaves numbers and dates alone", () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line1\nline2")).toBe("line1 line2");
    expect(csvCell(500)).toBe("500");
    expect(csvCell(null)).toBe("");
    expect(csvCell(new Date("2026-01-02T03:04:05.000Z"))).toBe("2026-01-02T03:04:05.000Z");
  });
  it("builds rows with CRLF line endings", () => {
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe("a,b\r\n1,x\r\n");
  });
});

describe("donation record protection", () => {
  it("refuses changes to amounts, donors and references, in any operator", () => {
    for (const update of [
      { $set: { amount: 1 } }, { $inc: { amount: -100 } }, { $unset: { donorEmail: 1 } }, { $rename: { amount: "x" } },
      { $set: { "campaignId": "x" } }, { amount: 5 }, { $set: { transactionId: "IQ1" } }, { $set: { "donorName.first": "x" } },
    ]) expect(touchesProtectedFields(update)).toBe(true);
    expect(touchesProtectedFields([{ $set: { amount: 1 } }])).toBe(true); // pipeline updates cannot be inspected
  });
  it("allows the fields the gateway flow needs", () => {
    expect(touchesProtectedFields({ $set: { paymentStatus: "VERIFIED", verifiedAt: new Date(), gatewayValId: "v", failureReason: "x" }, $unset: { failureReason: 1 } })).toBe(false);
    expect(touchesProtectedFields({ $set: { gatewayPageUrl: "https://x" } })).toBe(false);
    // what Mongoose adds to every update when timestamps are on:
    expect(touchesProtectedFields({ $set: { updatedAt: new Date(), gatewayPageUrl: "https://x" }, $setOnInsert: { createdAt: new Date() } })).toBe(false);
    expect(touchesProtectedFields(null)).toBe(false);
  });
});
