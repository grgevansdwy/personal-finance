import type { PlaidApi, CreditCardLiability } from "plaid/legacy";
import { plaidErrorCode } from "@/lib/plaid/client";
import { serviceClient } from "@/lib/supabase/service";
import { toCents } from "@/lib/money";

export type LiabilitiesStatus = "ok" | "needs_consent" | "unsupported" | "not_enabled" | "pending" | "error";

/** Map a Plaid error code from /liabilities/get to what we can tell the person. */
export function liabilitiesStatusFor(code: string | undefined): LiabilitiesStatus {
  switch (code) {
    case "ADDITIONAL_CONSENT_REQUIRED":
    case "PRODUCTS_NOT_SUPPORTED_BY_CONSENT":
      return "needs_consent";
    case "PRODUCTS_NOT_SUPPORTED":
    case "NO_LIABILITY_ACCOUNTS":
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

/** The card's standard purchase APR, if Plaid lists one. */
export function purchaseApr(card: CreditCardLiability): number | null {
  const p = card.aprs.find((a) => String(a.apr_type) === "purchase_apr");
  return p ? p.apr_percentage : null;
}

const dateOrNull = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
const centsOrNull = (n: number | null | undefined) => (n == null ? null : toCents(n));

/** How often to re-fetch card details. Due dates change monthly, so a few times a day is plenty. */
const REFRESH_MS = 6 * 60 * 60 * 1000;

/**
 * Fetch credit card details for one bank login and store them. Never throws: card details
 * are extra, so a problem here must not break transaction sync.
 */
export async function refreshLiabilities(
  client: PlaidApi,
  accessToken: string,
  item: { id: string; user_id: string; liabilities_checked_at?: string | null; liabilities_status?: string | null },
  opts: { force?: boolean } = {},
): Promise<LiabilitiesStatus | "skipped"> {
  const db = serviceClient();
  const { data: cards } = await db.from("accounts").select("id, plaid_account_id").eq("item_id", item.id).eq("type", "credit");
  if (!cards?.length) return "skipped";
  // "Pending" retries on the next sync. Statuses that only change after Reconnect (which
  // forces a refresh) are retried weekly; everything else every few hours.
  const last = item.liabilities_checked_at ? Date.parse(item.liabilities_checked_at) : 0;
  const age = Date.now() - last;
  const sticky = ["unsupported", "not_enabled", "needs_consent"].includes(item.liabilities_status ?? "");
  const wait = item.liabilities_status === "pending" ? 0 : sticky ? 7 * 24 * 3600 * 1000 : REFRESH_MS;
  if (!opts.force && age < wait) return "skipped";

  let status: LiabilitiesStatus = "ok";
  try {
    const res = await client.liabilitiesGet({ access_token: accessToken, options: { account_ids: cards.map((c) => c.plaid_account_id) } });
    const idByPlaid = new Map(cards.map((c) => [c.plaid_account_id, c.id]));
    const rows = (res.data.liabilities.credit ?? [])
      .filter((c) => c.account_id && idByPlaid.has(c.account_id))
      .map((c) => ({
        account_id: idByPlaid.get(c.account_id!)!,
        user_id: item.user_id,
        last_statement_balance_cents: centsOrNull(c.last_statement_balance),
        last_statement_date: dateOrNull(c.last_statement_issue_date),
        minimum_payment_cents: centsOrNull(c.minimum_payment_amount),
        next_payment_due_date: dateOrNull(c.next_payment_due_date),
        last_payment_cents: centsOrNull(c.last_payment_amount),
        last_payment_date: dateOrNull(c.last_payment_date),
        is_overdue: c.is_overdue,
        purchase_apr: purchaseApr(c),
        aprs: c.aprs.map((a) => ({ type: String(a.apr_type), percentage: a.apr_percentage })),
      }));
    if (rows.length) {
      const { error } = await db.from("credit_card_details").upsert(rows, { onConflict: "account_id" });
      if (error) throw new Error(error.message);
    }
  } catch (e) {
    status = liabilitiesStatusFor(plaidErrorCode(e));
    if (status === "error") console.warn("liabilities refresh failed:", plaidErrorCode(e) ?? (e instanceof Error ? e.message : e));
  }
  await db.from("plaid_items").update({ liabilities_status: status, liabilities_checked_at: new Date().toISOString() }).eq("id", item.id);
  return status;
}
