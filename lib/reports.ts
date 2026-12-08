import type { Txn } from "@/lib/types";
import { monthOf } from "@/lib/dates";

type Row = Pick<Txn, "kind" | "amount_cents" | "my_amount_cents" | "pending" | "category_id" | "display_name" | "txn_date" | "logo_url">;

export type Summary = {
  incomeCents: number;
  spendingCents: number;
  netCents: number;
  savingsRate: number | null; // 0..1, null when no income
  pendingCents: number;       // absolute pending money (in + out) included above
  count: number;
};

/** Spending is my share (after splits). A counted "expense" that is an inflow lowers spending. */
export function summarize(rows: Row[]): Summary {
  let income = 0, spending = 0, pending = 0, count = 0;
  for (const r of rows) {
    if (r.kind === "income") {
      income += r.amount_cents;
    } else if (r.kind === "expense") {
      spending += -r.my_amount_cents;
    } else continue;
    count++;
    if (r.pending) pending += Math.abs(r.kind === "expense" ? r.my_amount_cents : r.amount_cents);
  }
  const net = income - spending;
  return {
    incomeCents: income,
    spendingCents: spending,
    netCents: net,
    savingsRate: income > 0 ? net / income : null,
    pendingCents: pending,
    count,
  };
}

export type CategoryTotal = { categoryId: string | null; totalCents: number; count: number; prevCents: number };

export function spendingByCategory(rows: Row[], prevRows: Row[] = []): CategoryTotal[] {
  const map = new Map<string | null, CategoryTotal>();
  const get = (id: string | null) => {
    let v = map.get(id);
    if (!v) { v = { categoryId: id, totalCents: 0, count: 0, prevCents: 0 }; map.set(id, v); }
    return v;
  };
  for (const r of rows) if (r.kind === "expense") { const v = get(r.category_id); v.totalCents += -r.my_amount_cents; v.count++; }
  for (const r of prevRows) if (r.kind === "expense") get(r.category_id).prevCents += -r.my_amount_cents;
  return [...map.values()].filter((v) => v.totalCents !== 0 || v.prevCents !== 0).sort((a, b) => b.totalCents - a.totalCents);
}

export type MerchantTotal = { name: string; totalCents: number; count: number; logoUrl: string | null };

export function topMerchants(rows: Row[], limit = 8): MerchantTotal[] {
  const map = new Map<string, MerchantTotal>();
  for (const r of rows) {
    if (r.kind !== "expense") continue;
    const key = r.display_name.trim().toLowerCase();
    let v = map.get(key);
    if (!v) { v = { name: r.display_name, totalCents: 0, count: 0, logoUrl: r.logo_url }; map.set(key, v); }
    v.totalCents += -r.my_amount_cents;
    v.count++;
    if (!v.logoUrl && r.logo_url) v.logoUrl = r.logo_url;
  }
  return [...map.values()].sort((a, b) => b.totalCents - a.totalCents).slice(0, limit);
}

export type TrendPoint = { month: string; incomeCents: number; spendingCents: number; netCents: number };

export function monthlyTrend(rows: Row[], months: string[]): TrendPoint[] {
  const by = new Map<string, Row[]>();
  for (const r of rows) {
    const m = monthOf(r.txn_date);
    if (!by.has(m)) by.set(m, []);
    by.get(m)!.push(r);
  }
  return months.map((m) => {
    const s = summarize(by.get(m) ?? []);
    return { month: m, incomeCents: s.incomeCents, spendingCents: s.spendingCents, netCents: s.netCents };
  });
}
