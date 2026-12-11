import "server-only";
import { serviceClient } from "@/lib/supabase/service";

/** Plaid's free production plan allows this many bank logins per Plaid account, ever. */
export const BANK_LOGIN_LIMIT = 10;

/**
 * Bank logins used on one Plaid account (null = the app's own keys). The limit belongs to
 * the Plaid account, so it counts every Item ever created with those keys, by anyone,
 * including disconnected and immediately-removed ones: Plaid never gives a slot back.
 */
export async function bankLoginsUsed(plaidClientId: string | null): Promise<number> {
  let q = serviceClient()
    .from("plaid_item_log")
    .select("plaid_item_id", { count: "exact", head: true })
    .not("institution_id", "like", "ins_109508%");
  q = plaidClientId ? q.eq("plaid_client_id", plaidClientId) : q.is("plaid_client_id", null);
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Record a newly created Plaid Item so the limit count stays honest. Never throws. */
export async function logPlaidItem(row: { plaid_item_id: string; user_id: string; plaid_client_id: string | null; institution_id: string }) {
  const { error } = await serviceClient().from("plaid_item_log").upsert(row, { onConflict: "plaid_item_id", ignoreDuplicates: true });
  if (error) console.warn("plaid_item_log:", error.message);
}
