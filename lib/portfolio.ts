// Loads investment accounts, holdings and securities (through RLS) into a Portfolio.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPortfolio, type HoldingRow, type InvAccount, type SecurityRow } from "@/lib/investments";

export async function getPortfolio(db: SupabaseClient) {
  const [accts, items, holdings, securities] = await Promise.all([
    db.from("accounts").select("id, item_id, name, mask, subtype, current_balance_cents").eq("type", "investment").eq("is_hidden", false),
    db.from("plaid_items").select("id, institution_name, status, investments_status, last_synced_at"),
    db.from("holdings").select("account_id, plaid_security_id, quantity, price, value_cents, cost_basis_cents"),
    db.from("securities").select("plaid_security_id, ticker, name, type, sector"),
  ]);
  for (const r of [accts, items, holdings, securities]) if (r.error) throw new Error(r.error.message);
  const item = new Map((items.data ?? []).map((i) => [i.id as string, i]));
  const accounts: InvAccount[] = (accts.data ?? [])
    .filter((a) => item.get(a.item_id)?.status !== "disconnected")
    .map((a) => ({
      id: a.id,
      name: a.name,
      mask: a.mask,
      subtype: a.subtype,
      institution_name: (item.get(a.item_id)?.institution_name as string) ?? "",
      current_balance_cents: a.current_balance_cents,
    }));
  const holdingRows = (holdings.data ?? []).map((h) => ({ ...h, quantity: Number(h.quantity), price: h.price == null ? null : Number(h.price) })) as HoldingRow[];
  const portfolio = buildPortfolio(accounts, holdingRows, (securities.data ?? []) as SecurityRow[]);
  const investItemIds = new Set((accts.data ?? []).map((a) => a.item_id as string));
  const logins = (items.data ?? []).filter((i) => investItemIds.has(i.id) && i.status !== "disconnected");
  return {
    portfolio,
    needsConsent: logins.filter((i) => i.investments_status === "needs_consent").map((i) => i.institution_name as string),
    notEnabled: logins.some((i) => i.investments_status === "not_enabled"),
    lastUpdated: logins.map((i) => i.last_synced_at as string | null).filter(Boolean).sort().at(-1) ?? null,
  };
}
