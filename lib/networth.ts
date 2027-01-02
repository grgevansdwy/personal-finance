// Net worth and credit card payment math. Pure functions, plus loaders that read through RLS.
import type { SupabaseClient } from "@supabase/supabase-js";
import { daysBetween } from "@/lib/dates";
import type { MoneyAccount } from "@/lib/money-now";
import { account401k, snapshots401k, type PayProfile } from "@/lib/pay";

export { daysBetween };

export type AutopayMode = "unknown" | "off" | "minimum" | "statement" | "full" | "fixed";
export const AUTOPAY_MODES: AutopayMode[] = ["unknown", "off", "minimum", "statement", "full", "fixed"];

export type BalanceAccount = { id: string; type: string; current_balance_cents: number | null; is_hidden: boolean };
export type Snapshot = { account_id: string; snapshot_date: string; current_balance_cents: number | null };

/** Credit cards and loans count against net worth; everything else (cash, investments) for it. */
export function isLiability(type: string): boolean {
  return type === "credit" || type === "loan";
}

export function netWorthOf(accounts: BalanceAccount[]) {
  let assets = 0;
  let liabilities = 0;
  let investments = 0;
  for (const a of accounts) {
    if (a.is_hidden || a.current_balance_cents == null) continue;
    if (isLiability(a.type)) liabilities += a.current_balance_cents;
    else assets += a.current_balance_cents;
    if (a.type === "investment") investments += a.current_balance_cents;
  }
  return {
    assetsCents: assets,
    liabilitiesCents: liabilities,
    netWorthCents: assets - liabilities,
    investmentsCents: investments,
    cashCents: assets - investments,
  };
}

function nextDay(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

/**
 * Daily net worth from saved balance snapshots. A day without a snapshot for an account
 * uses that account's last known balance, so a missed sync doesn't show as a dip.
 */
export function netWorthHistory(accounts: BalanceAccount[], snaps: Snapshot[], today: string) {
  const byId = new Map(accounts.filter((a) => !a.is_hidden).map((a) => [a.id, a]));
  const relevant = snaps.filter((s) => byId.has(s.account_id) && s.current_balance_cents != null && s.snapshot_date <= today);
  if (!relevant.length) return [];
  const byDate = new Map<string, Snapshot[]>();
  for (const s of relevant) byDate.set(s.snapshot_date, [...(byDate.get(s.snapshot_date) ?? []), s]);
  const first = [...byDate.keys()].sort()[0];
  const last = new Map<string, number>();
  const out: { date: string; netWorthCents: number }[] = [];
  for (let d = first; d <= today; d = nextDay(d)) {
    for (const s of byDate.get(d) ?? []) last.set(s.account_id, s.current_balance_cents!);
    let nw = 0;
    for (const [id, bal] of last) nw += isLiability(byId.get(id)!.type) ? -bal : bal;
    out.push({ date: d, netWorthCents: nw });
  }
  return out;
}

export type CardDetails = {
  last_statement_balance_cents: number | null;
  last_statement_date: string | null;
  minimum_payment_cents: number | null;
  next_payment_due_date: string | null;
  last_payment_cents: number | null;
  last_payment_date: string | null;
  is_overdue: boolean | null;
  purchase_apr: number | null;
};

export type PaymentStatus =
  | { kind: "no_data" }
  | { kind: "nothing_due" }
  | { kind: "paid"; amountCents: number; date: string }
  | { kind: "min_paid"; amountCents: number; date: string }
  | { kind: "partly_paid"; amountCents: number; date: string; dueDate: string | null; days: number | null }
  | { kind: "overdue"; dueDate: string | null }
  | { kind: "due"; dueDate: string | null; days: number | null };

/** Has the latest statement been paid, and if not, when is it due? */
export function paymentStatus(d: CardDetails | null, today: string): PaymentStatus {
  if (!d || (d.last_statement_balance_cents == null && d.next_payment_due_date == null)) return { kind: "no_data" };
  const stmt = d.last_statement_balance_cents ?? 0;
  const due = d.next_payment_due_date;
  const days = due ? daysBetween(today, due) : null;
  if (stmt <= 0) return { kind: "nothing_due" };
  // Payments on or after the statement date count toward that statement.
  const paidAfter = d.last_payment_date && d.last_statement_date && d.last_payment_date >= d.last_statement_date;
  if (paidAfter && d.last_payment_cents != null && d.last_payment_cents > 0) {
    const p = { amountCents: d.last_payment_cents, date: d.last_payment_date! };
    if (d.last_payment_cents >= stmt) return { kind: "paid", ...p };
    if (d.minimum_payment_cents != null && d.last_payment_cents >= d.minimum_payment_cents) return { kind: "min_paid", ...p };
    return { kind: "partly_paid", ...p, dueDate: due, days };
  }
  if (d.is_overdue || (days != null && days < 0)) return { kind: "overdue", dueDate: due };
  return { kind: "due", dueDate: due, days };
}

/** What autopay will take, given the person's setting. Null when unknown or off. */
export function autopayAmount(
  mode: AutopayMode,
  fixedCents: number | null,
  d: CardDetails | null,
  currentBalanceCents: number | null,
): number | null {
  switch (mode) {
    case "minimum":
      return d?.minimum_payment_cents ?? null;
    case "statement":
      return d?.last_statement_balance_cents ?? null;
    case "full":
      return currentBalanceCents;
    case "fixed":
      return fixedCents;
    default:
      return null;
  }
}

export type CardRow = {
  id: string;
  name: string;
  mask: string | null;
  institution_name: string;
  current_balance_cents: number | null;
  credit_limit_cents: number | null;
  autopay: AutopayMode;
  autopay_fixed_cents: number | null;
  details: CardDetails | null;
};

export async function getCards(db: SupabaseClient): Promise<CardRow[]> {
  const [accts, details, items] = await Promise.all([
    db
      .from("accounts")
      .select("id, item_id, name, mask, current_balance_cents, credit_limit_cents, autopay, autopay_fixed_cents")
      .eq("type", "credit")
      .eq("is_hidden", false),
    db.from("credit_card_details").select("*"),
    db.from("plaid_items").select("id, institution_name, status"),
  ]);
  if (accts.error) throw new Error(accts.error.message);
  const det = new Map((details.data ?? []).map((d) => [d.account_id as string, d as CardDetails]));
  const item = new Map((items.data ?? []).map((i) => [i.id as string, i]));
  return (accts.data ?? [])
    .filter((a) => item.get(a.item_id)?.status !== "disconnected")
    .map((a) => ({
      id: a.id,
      name: a.name,
      mask: a.mask,
      institution_name: (item.get(a.item_id)?.institution_name as string) ?? "",
      current_balance_cents: a.current_balance_cents,
      credit_limit_cents: a.credit_limit_cents,
      autopay: a.autopay as AutopayMode,
      autopay_fixed_cents: a.autopay_fixed_cents,
      details: det.get(a.id) ?? null,
    }));
}

/** Balances and up to `days` of history, for accounts on connected banks plus the estimated 401(k). */
export async function getNetWorth(db: SupabaseClient, today: string, pay: PayProfile | null = null, days = 180) {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  const [accts, items] = await Promise.all([
    db.from("accounts").select("id, item_id, name, mask, type, subtype, current_balance_cents, is_hidden"),
    db.from("plaid_items").select("id, institution_name, status"),
  ]);
  if (accts.error) throw new Error(accts.error.message);
  if (items.error) throw new Error(items.error.message);
  const live = new Map((items.data ?? []).filter((i) => i.status !== "disconnected").map((i) => [i.id as string, i.institution_name as string]));
  const accounts = (accts.data ?? [])
    .filter((a) => live.has(a.item_id))
    .map((a) => ({ ...a, institution_name: live.get(a.item_id) ?? "" })) as MoneyAccount[];
  // Page through snapshots (accounts × days can pass the 1000-row default).
  const snaps: Snapshot[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await db
      .from("balance_snapshots")
      .select("account_id, snapshot_date, current_balance_cents")
      .gte("snapshot_date", from)
      .order("snapshot_date")
      .order("account_id")
      .range(page * 1000, page * 1000 + 999);
    if (error) throw new Error(error.message);
    snaps.push(...((data ?? []) as Snapshot[]));
    if (!data || data.length < 1000) break;
  }
  const k401 = pay && account401k(pay, today);
  if (pay && k401) {
    accounts.push({ ...k401, type: "investment", is_hidden: false });
    // Start where the banks' history starts, so the chart doesn't open with only the 401(k).
    if (snaps.length) snaps.push(...snapshots401k(pay, snaps[0].snapshot_date, today));
  }
  return { ...netWorthOf(accounts), history: netWorthHistory(accounts, snaps, today), accounts };
}
