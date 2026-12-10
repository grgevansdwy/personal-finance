import "server-only";
import { serviceClient } from "@/lib/supabase/service";

/** Plaid's free production plan allows this many bank logins per Plaid account, ever. */
export const BANK_LOGIN_LIMIT = 10;

/**
 * Bank logins used on this Plaid account by everyone using the app (the limit is shared).
 * Counts every non-Sandbox connection ever made, including disconnected ones, because
 * Plaid never gives a slot back. Returns only a number, never other people's data.
 */
export async function bankLoginsUsed(): Promise<number> {
  const { count, error } = await serviceClient()
    .from("plaid_items")
    .select("id", { count: "exact", head: true })
    .not("institution_id", "like", "ins_109508%");
  if (error) throw new Error(error.message);
  return count ?? 0;
}
