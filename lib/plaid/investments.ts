import type { PlaidApi, Holding, Security } from "plaid/legacy";
import { plaidErrorCode } from "@/lib/plaid/client";
import { serviceClient } from "@/lib/supabase/service";
import { toCents } from "@/lib/money";
import type { LiabilitiesStatus } from "@/lib/plaid/liabilities";

export type InvestmentsStatus = LiabilitiesStatus;

export function investmentsStatusFor(code: string | undefined): InvestmentsStatus {
  switch (code) {
    case "ADDITIONAL_CONSENT_REQUIRED":
    case "PRODUCTS_NOT_SUPPORTED_BY_CONSENT":
      return "needs_consent";
    case "PRODUCTS_NOT_SUPPORTED":
    case "NO_INVESTMENT_ACCOUNTS":
    case "NO_INVESTMENT_AUTH_ACCOUNTS":
    case "INSTITUTION_NOT_SUPPORTED":
      return "unsupported";
    case "INVALID_PRODUCT":
    case "PRODUCT_NOT_ENABLED":
      return "not_enabled";
    case "PRODUCT_NOT_READY":
      return "pending";
    default:
      return "error";
  }
}

const dateOrNull = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
const num = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : n);

/** Rows for our tables from a /investments/holdings/get response. */
export function mapHoldings(
  userId: string,
  accountIdByPlaid: Map<string, string>,
  holdings: Holding[],
  securities: Security[],
) {
  const secRows = securities.map((s) => ({
    user_id: userId,
    plaid_security_id: s.security_id,
    ticker: s.ticker_symbol ?? null,
    name: s.name ?? null,
    type: s.type ?? null,
    subtype: (s as { subtype?: string | null }).subtype ?? null,
    close_price: num(s.close_price),
    close_price_as_of: dateOrNull(s.close_price_as_of),
    is_cash_equivalent: s.is_cash_equivalent ?? null,
    iso_currency_code: s.iso_currency_code ?? null,
    sector: (s as { sector?: string | null }).sector ?? null,
    industry: (s as { industry?: string | null }).industry ?? null,
  }));
  // Several lots of the same security in one account: combine them.
  const byKey = new Map<string, {
    user_id: string; account_id: string; plaid_security_id: string; quantity: number; price: number | null;
    price_as_of: string | null; value_cents: number; cost_basis_cents: number | null; iso_currency_code: string;
  }>();
  for (const h of holdings) {
    const accountId = accountIdByPlaid.get(h.account_id);
    if (!accountId) continue;
    const key = `${accountId}|${h.security_id}`;
    const value = toCents(h.institution_value ?? (h.quantity ?? 0) * (h.institution_price ?? 0));
    const cost = h.cost_basis == null ? null : toCents(h.cost_basis);
    const prev = byKey.get(key);
    if (prev) {
      prev.quantity += h.quantity ?? 0;
      prev.value_cents += value;
      prev.cost_basis_cents = prev.cost_basis_cents == null || cost == null ? null : prev.cost_basis_cents + cost;
      continue;
    }
    byKey.set(key, {
      user_id: userId,
      account_id: accountId,
      plaid_security_id: h.security_id,
      quantity: h.quantity ?? 0,
      price: num(h.institution_price),
      price_as_of: dateOrNull(h.institution_price_as_of),
      value_cents: value,
      cost_basis_cents: cost,
      iso_currency_code: h.iso_currency_code ?? "USD",
    });
  }
  return { securities: secRows, holdings: [...byKey.values()] };
}

const REFRESH_MS = 4 * 60 * 60 * 1000;

/**
 * Fetch holdings for one bank login and replace what we store. Never throws: holdings are
 * extra, so a problem here must not break transaction sync.
 */
export async function refreshInvestments(
  client: PlaidApi,
  accessToken: string,
  item: { id: string; user_id: string; investments_checked_at?: string | null; investments_status?: string | null },
  opts: { force?: boolean } = {},
): Promise<InvestmentsStatus | "skipped"> {
  const db = serviceClient();
  const { data: accts } = await db.from("accounts").select("id, plaid_account_id").eq("item_id", item.id).eq("type", "investment");
  if (!accts?.length) return "skipped";
  const last = item.investments_checked_at ? Date.parse(item.investments_checked_at) : 0;
  const sticky = ["unsupported", "not_enabled", "needs_consent"].includes(item.investments_status ?? "");
  const wait = item.investments_status === "pending" ? 0 : sticky ? 7 * 24 * 3600 * 1000 : REFRESH_MS;
  if (!opts.force && Date.now() - last < wait) return "skipped";

  let status: InvestmentsStatus = "ok";
  try {
    const res = await client.investmentsHoldingsGet({ access_token: accessToken, options: { account_ids: accts.map((a) => a.plaid_account_id) } });
    const idByPlaid = new Map(accts.map((a) => [a.plaid_account_id, a.id]));
    const rows = mapHoldings(item.user_id, idByPlaid, res.data.holdings, res.data.securities);
    if (rows.securities.length) {
      const { error } = await db.from("securities").upsert(rows.securities, { onConflict: "user_id,plaid_security_id" });
      if (error) throw new Error(error.message);
    }
    if (rows.holdings.length) {
      const { error } = await db.from("holdings").upsert(rows.holdings, { onConflict: "account_id,plaid_security_id" });
      if (error) throw new Error(error.message);
    }
    // Positions that were sold: drop them, but only for accounts Plaid answered for.
    const keep = new Set(rows.holdings.map((h) => `${h.account_id}|${h.plaid_security_id}`));
    const { data: existing } = await db.from("holdings").select("id, account_id, plaid_security_id").in("account_id", accts.map((a) => a.id));
    const gone = (existing ?? []).filter((h) => !keep.has(`${h.account_id}|${h.plaid_security_id}`)).map((h) => h.id);
    if (gone.length) await db.from("holdings").delete().in("id", gone);
  } catch (e) {
    const code = plaidErrorCode(e);
    status = code ? investmentsStatusFor(code) : "error";
    console.warn("investments refresh:", code ?? (e instanceof Error ? e.message : e));
  }
  await db.from("plaid_items").update({ investments_status: status, investments_checked_at: new Date().toISOString() }).eq("id", item.id);
  return status;
}
