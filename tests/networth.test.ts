import { describe, expect, it } from "vitest";
import { autopayAmount, netWorthHistory, netWorthOf, paymentStatus, type CardDetails } from "@/lib/networth";

const acct = (id: string, type: string, bal: number | null, hidden = false) => ({ id, type, current_balance_cents: bal, is_hidden: hidden });
const card = (o: Partial<CardDetails>): CardDetails => ({
  last_statement_balance_cents: 50_000,
  last_statement_date: "2026-11-20",
  minimum_payment_cents: 3_500,
  next_payment_due_date: "2026-12-15",
  last_payment_cents: null,
  last_payment_date: null,
  is_overdue: false,
  purchase_apr: 24.99,
  ...o,
});

describe("netWorthOf", () => {
  it("adds cash and investments, subtracts cards and loans, skips hidden and unknown", () => {
    const r = netWorthOf([
      acct("a", "depository", 1_000_00),
      acct("b", "investment", 5_000_00),
      acct("c", "credit", 300_00),
      acct("d", "loan", 2_000_00),
      acct("e", "depository", 9_999_00, true),
      acct("f", "depository", null),
    ]);
    expect(r).toEqual({ assetsCents: 6_000_00, liabilitiesCents: 2_300_00, netWorthCents: 3_700_00, investmentsCents: 5_000_00, cashCents: 1_000_00 });
  });
});

describe("netWorthHistory", () => {
  it("carries the last known balance over days without a snapshot", () => {
    const accts = [acct("a", "depository", 0), acct("c", "credit", 0)];
    const h = netWorthHistory(
      accts,
      [
        { account_id: "a", snapshot_date: "2026-12-01", current_balance_cents: 1000 },
        { account_id: "c", snapshot_date: "2026-12-01", current_balance_cents: 200 },
        { account_id: "a", snapshot_date: "2026-12-03", current_balance_cents: 1500 },
      ],
      "2026-12-04",
    );
    expect(h).toEqual([
      { date: "2026-12-01", netWorthCents: 800 },
      { date: "2026-12-02", netWorthCents: 800 },
      { date: "2026-12-03", netWorthCents: 1300 },
      { date: "2026-12-04", netWorthCents: 1300 },
    ]);
  });
  it("is empty without snapshots", () => {
    expect(netWorthHistory([acct("a", "depository", 1)], [], "2026-12-04")).toEqual([]);
  });
});

describe("paymentStatus", () => {
  const today = "2026-12-10";
  it("due in N days when nothing paid since the statement", () => {
    expect(paymentStatus(card({}), today)).toEqual({ kind: "due", dueDate: "2026-12-15", days: 5 });
  });
  it("ignores payments made before the statement", () => {
    expect(paymentStatus(card({ last_payment_cents: 90_000, last_payment_date: "2026-11-01" }), today).kind).toBe("due");
  });
  it("paid in full, minimum, or partly", () => {
    expect(paymentStatus(card({ last_payment_cents: 50_000, last_payment_date: "2026-12-01" }), today).kind).toBe("paid");
    expect(paymentStatus(card({ last_payment_cents: 4_000, last_payment_date: "2026-12-01" }), today).kind).toBe("min_paid");
    expect(paymentStatus(card({ last_payment_cents: 1_000, last_payment_date: "2026-12-01" }), today).kind).toBe("partly_paid");
  });
  it("overdue when the due date passed or the bank says so", () => {
    expect(paymentStatus(card({ next_payment_due_date: "2026-12-05" }), today).kind).toBe("overdue");
    expect(paymentStatus(card({ is_overdue: true }), today).kind).toBe("overdue");
  });
  it("nothing due on a zero statement; no data without details", () => {
    expect(paymentStatus(card({ last_statement_balance_cents: 0 }), today).kind).toBe("nothing_due");
    expect(paymentStatus(null, today).kind).toBe("no_data");
  });
});

describe("autopayAmount", () => {
  const d = card({});
  it("follows the chosen mode", () => {
    expect(autopayAmount("minimum", null, d, 70_000)).toBe(3_500);
    expect(autopayAmount("statement", null, d, 70_000)).toBe(50_000);
    expect(autopayAmount("full", null, d, 70_000)).toBe(70_000);
    expect(autopayAmount("fixed", 20_000, d, 70_000)).toBe(20_000);
    expect(autopayAmount("off", null, d, 70_000)).toBeNull();
    expect(autopayAmount("unknown", null, d, 70_000)).toBeNull();
  });
});
