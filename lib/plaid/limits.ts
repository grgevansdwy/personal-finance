import "server-only";
import { serviceClient } from "@/lib/supabase/service";

/** Plaid's free production plan allows this many bank logins per Plaid account, ever. */
export const BANK_LOGIN_LIMIT = 10;

/**
 * Bank logins used on one Plaid account (null = the app's own keys). The limit belongs to
 * the Plaid account, so it counts everyone's connections made with those keys, including
 * disconnected ones, because Plaid never gives a slot back. Returns only a number.
 */
export async function bankLoginsUsed(plaidClientId: string | null): Promise<number> {
  let q = serviceClient()
    .from("plaid_items")
    .select("id", { count: "exact", head: true })
    .not("institution_id", "like", "ins_109508%");
  q = plaidClientId ? q.eq("plaid_client_id", plaidClientId) : q.is("plaid_client_id", null);
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}
