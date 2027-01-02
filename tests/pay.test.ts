import { describe, expect, it } from "vitest";
import { account401k, contribution, estimate401k, nextPayday, paycheck, paydaysBetween, project401k, snapshots401k, type PayProfile } from "@/lib/pay";

const p: PayProfile = {
  paystub_date: "2026-12-31", gross_cents: 300_000,
  taxes: [{ label: "Federal", detail: "", cents: 40_000 }, { label: "Social Security", detail: "", cents: 18_600 }],
  benefits: [{ label: "Medical", detail: "", cents: 10_000 }, { label: "Dental", detail: "", cents: 1_001 }],
  benefits_start: "2027-01-01",
  k401_provider: "Provider", k401_pct: 4, match_pct: 100, match_up_to_pct: 4,
  k401_balance_cents: 24_000, k401_balance_date: "2026-12-31", growth_pct: 0,
};

describe("paydays", () => {
  it("moves weekend paydays to the Friday before", () => {
    // Jan 31 2027 is a Sunday; Feb 28 2027 is a Sunday; May 15 2027 is a Saturday.
    expect(paydaysBetween("2026-12-31", "2027-02-28")).toEqual(["2027-01-15", "2027-01-29", "2027-02-15", "2027-02-26"]);
    expect(paydaysBetween("2027-05-01", "2027-05-15")).toEqual(["2027-05-14"]);
  });
  it("finds the next payday, also when this month's are over", () => {
    expect(nextPayday("2027-01-01")).toBe("2027-01-15");
    expect(nextPayday("2027-01-15")).toBe("2027-01-29");
    expect(nextPayday("2027-01-30")).toBe("2027-02-15");
  });
});

describe("paycheck", () => {
  it("takes half the monthly benefits once coverage has started", () => {
    expect(paycheck(p, "2026-12-31")).toMatchObject({ benefitsCents: 0, netCents: 229_400 });
    expect(paycheck(p, "2027-01-15")).toMatchObject({ benefitsCents: 5_501, netCents: 223_899 });
  });
});

describe("401(k)", () => {
  it("caps the match", () => {
    expect(contribution(p)).toEqual({ mineCents: 12_000, companyCents: 12_000, totalCents: 24_000 });
    expect(contribution({ ...p, k401_pct: 10 })).toMatchObject({ mineCents: 30_000, companyCents: 12_000 });
    expect(contribution({ ...p, k401_pct: 2, match_pct: 50 })).toMatchObject({ mineCents: 6_000, companyCents: 3_000 });
  });
  it("counts up from the known balance", () => {
    expect(estimate401k(p, "2027-01-01")).toMatchObject({ balanceCents: 24_000, paychecks: 0 });
    expect(estimate401k(p, "2027-01-29")).toMatchObject({ balanceCents: 72_000, addedCents: 48_000, growthCents: 0, paychecks: 2 });
  });
  it("grows a balance at the yearly rate", () => {
    const g = { ...p, growth_pct: 10, k401_pct: 0 };
    expect(estimate401k(g, "2027-12-31").balanceCents).toBe(26_400);
    expect(project401k(g, 100_000, 2).totalCents).toBe(121_000);
  });
  it("projects contributions without growth exactly", () => {
    expect(project401k(p, 24_000, 1)).toEqual({ years: 1, mineCents: 288_000, companyCents: 288_000, growthCents: 0, totalCents: 600_000 });
  });
});

describe("401(k) as an account", () => {
  it("uses the estimate, and is left out without a 401(k)", () => {
    expect(account401k(p, "2027-01-29")).toMatchObject({ current_balance_cents: 72_000, subtype: "401k", estimated: true });
    expect(account401k({ ...p, k401_pct: 0, k401_balance_cents: 0 }, "2027-01-29")).toBeNull();
  });
  it("has a daily history that works backwards past the known balance", () => {
    const h = snapshots401k({ ...p, k401_balance_cents: 72_000, k401_balance_date: "2027-01-29" }, "2026-12-14", "2027-02-15");
    const on = (d: string) => h.find((s) => s.snapshot_date === d)?.current_balance_cents;
    expect([on("2026-12-14"), on("2026-12-31"), on("2027-01-15"), on("2027-01-29"), on("2027-02-15")]).toEqual([0, 24_000, 48_000, 72_000, 96_000]);
  });
});
