import { describe, expect, it } from "vitest";
import { summarize, spendingByCategory, topMerchants, monthlyTrend } from "@/lib/reports";

const row = (p: Record<string, unknown>) => ({ kind: "expense", amount_cents: -1000, my_amount_cents: -1000, pending: false, category_id: "food", display_name: "X", txn_date: "2026-11-10", logo_url: null, ...p }) as never;

describe("reports", () => {
  it("dinner split: $120 with $80 owed counts $40 spending", () => {
    const s = summarize([row({ amount_cents: -12000, my_amount_cents: -4000 })]);
    expect(s.spendingCents).toBe(4000);
  });
  it("ignores transfers and excluded; computes net and savings rate", () => {
    const s = summarize([
      row({ kind: "income", amount_cents: 500000, my_amount_cents: 500000 }),
      row({ amount_cents: -100000, my_amount_cents: -100000 }),
      row({ kind: "transfer", amount_cents: -80000, my_amount_cents: -80000 }),
      row({ kind: "excluded", amount_cents: 4000, my_amount_cents: 4000 }),
    ]);
    expect(s).toMatchObject({ incomeCents: 500000, spendingCents: 100000, netCents: 400000 });
    expect(s.savingsRate).toBeCloseTo(0.8);
  });
  it("tracks pending amounts", () => {
    expect(summarize([row({ pending: true, amount_cents: -850, my_amount_cents: -850 })]).pendingCents).toBe(850);
  });
  it("no income = no savings rate", () => {
    expect(summarize([row({})]).savingsRate).toBeNull();
  });
  it("groups by category with previous month", () => {
    const out = spendingByCategory([row({}), row({ category_id: "rent", my_amount_cents: -200000 })], [row({ my_amount_cents: -500 })]);
    expect(out[0]).toMatchObject({ categoryId: "rent", totalCents: 200000 });
    expect(out[1]).toMatchObject({ categoryId: "food", totalCents: 1000, prevCents: 500 });
  });
  it("top merchants merge by name", () => {
    const out = topMerchants([row({ display_name: "Starbucks" }), row({ display_name: "starbucks " }), row({ display_name: "Shell" })]);
    expect(out[0]).toMatchObject({ totalCents: 2000, count: 2 });
  });
  it("trend fills empty months", () => {
    const out = monthlyTrend([row({ txn_date: "2026-12-01" })], ["2026-11", "2026-12"]);
    expect(out.map((p) => p.spendingCents)).toEqual([0, 1000]);
  });
});
