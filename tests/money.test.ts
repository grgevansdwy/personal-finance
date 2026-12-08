import { describe, expect, it } from "vitest";
import { plaidAmountToCents, splitEvenly, parseDollarsToCents, formatCents } from "@/lib/money";

describe("money", () => {
  it("flips Plaid's sign (positive = money out in Plaid)", () => {
    expect(plaidAmountToCents(12.34)).toBe(-1234);
    expect(plaidAmountToCents(-500)).toBe(50000);
    expect(plaidAmountToCents(0)).toBe(0);
    expect(Object.is(plaidAmountToCents(0), -0)).toBe(false);
  });
  it("avoids float drift", () => {
    expect(plaidAmountToCents(0.1 + 0.2)).toBe(-30);
    expect(plaidAmountToCents(19.99)).toBe(-1999);
  });
  it("splits evenly with remainder on first shares", () => {
    expect(splitEvenly(12000, 3)).toEqual([4000, 4000, 4000]);
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(splitEvenly(1000, 3).reduce((a, b) => a + b)).toBe(1000);
  });
  it("parses dollars", () => {
    expect(parseDollarsToCents("$1,234.5")).toBe(123450);
    expect(parseDollarsToCents("40")).toBe(4000);
    expect(parseDollarsToCents("abc")).toBeNull();
    expect(parseDollarsToCents("1.234")).toBeNull();
  });
  it("formats", () => {
    expect(formatCents(-4000)).toBe("−$40.00");
    expect(formatCents(4000, { sign: true })).toBe("+$40.00");
  });
});
