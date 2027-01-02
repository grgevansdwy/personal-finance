import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PayProfile } from "@/lib/pay";
import type { Category, Person, Split, Txn } from "@/lib/types";

export const TXN_COLUMNS =
  "id, account_id, plaid_transaction_id, pending, amount_cents, bank_amount_cents, user_amount_cents, txn_date, bank_txn_date, user_date, posted_date, name, merchant_name, original_description, user_name, display_name, logo_url, pfc_primary, pfc_detailed, auto_kind, auto_category_id, user_kind, user_category_id, kind, category_id, notes, reviewed_at, split_cents, my_amount_cents, account_name, account_mask, account_type, account_subtype, institution_name";

export type Settings = { timezone: string; start_date: string };

export async function getSettings(db: SupabaseClient): Promise<Settings> {
  const { data } = await db.from("user_settings").select("timezone, start_date").maybeSingle();
  if (data) return data as Settings;
  await db.rpc("ensure_my_setup");
  const again = await db.from("user_settings").select("timezone, start_date").maybeSingle();
  return (again.data as Settings) ?? { timezone: "America/Los_Angeles", start_date: "2026-11-01" };
}

/** All visible transactions in [from, to]. Pages through results so nothing is cut off. */
export async function txnsInRange(db: SupabaseClient, from: string, to: string): Promise<Txn[]> {
  const out: Txn[] = [];
  const page = 1000;
  for (let offset = 0; ; offset += page) {
    const { data, error } = await db
      .from("v_transactions")
      .select(TXN_COLUMNS)
      .gte("txn_date", from)
      .lte("txn_date", to)
      .order("txn_date", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + page - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as Txn[]));
    if (!data || data.length < page) break;
  }
  return out;
}

export async function getCategories(db: SupabaseClient): Promise<Category[]> {
  const { data, error } = await db.from("categories").select("id, name, plaid_key, color, sort").order("sort").order("name");
  if (error) throw new Error(error.message);
  return (data ?? []) as Category[];
}

export async function getPeople(db: SupabaseClient): Promise<Person[]> {
  const { data, error } = await db.from("people").select("id, name, venmo_handle, phone_or_email").order("name");
  if (error) throw new Error(error.message);
  return (data ?? []) as Person[];
}

export type ItemRow = {
  id: string;
  institution_id: string;
  institution_name: string;
  status: string;
  last_error: string | null;
  last_synced_at: string | null;
  created_at: string;
  liabilities_status: string | null;
  investments_status: string | null;
  has_transactions: boolean;
};

export async function getItems(db: SupabaseClient): Promise<ItemRow[]> {
  const { data, error } = await db
    .from("plaid_items")
    .select("id, institution_id, institution_name, status, last_error, last_synced_at, created_at, liabilities_status, investments_status, has_transactions")
    .order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as ItemRow[];
}

export type AccountRow = {
  id: string;
  item_id: string;
  name: string;
  official_name: string | null;
  mask: string | null;
  type: string;
  subtype: string | null;
  current_balance_cents: number | null;
  available_balance_cents: number | null;
  is_hidden: boolean;
};

export async function getAccounts(db: SupabaseClient): Promise<AccountRow[]> {
  const { data, error } = await db
    .from("accounts")
    .select("id, item_id, name, official_name, mask, type, subtype, current_balance_cents, available_balance_cents, is_hidden")
    .order("type")
    .order("name");
  if (error) throw new Error(error.message);
  return (data ?? []) as AccountRow[];
}

export async function countToReview(db: SupabaseClient): Promise<number> {
  const { count } = await db.from("v_transactions").select("id", { count: "exact", head: true }).is("reviewed_at", null);
  return count ?? 0;
}

/** `person_code` is the person's current code, for the next request. */
export type OpenSplit = Split & { person_name: string; person_code: string };

export async function getSplits(db: SupabaseClient, status: "open" | "requested"): Promise<OpenSplit[]> {
  const { data, error } = await db
    .from("splits")
    .select("id, transaction_id, person_id, amount_cents, status, requested_at, request_code, note, created_at, people(name, request_code)")
    .eq("status", status)
    .order(status === "open" ? "created_at" : "requested_at", { ascending: status === "open" });
  if (error) throw new Error(error.message);
  return (data ?? []).map((s) => {
    const { people, ...rest } = s as unknown as Split & { people: { name: string; request_code: string } | null };
    return { ...rest, person_name: people?.name ?? "?", person_code: people?.request_code ?? "" };
  });
}

export async function getTxnsByIds(db: SupabaseClient, ids: string[]): Promise<Map<string, Pick<Txn, "id" | "display_name" | "txn_date" | "amount_cents" | "account_name" | "account_mask">>> {
  const map = new Map();
  if (!ids.length) return map;
  // Splits may point at rows outside the visible window, so read the base table.
  const { data } = await db
    .from("transactions")
    .select("id, name, merchant_name, user_name, txn_date, user_date, amount_cents, user_amount_cents, accounts(name, mask)")
    .in("id", ids);
  for (const t of (data ?? []) as unknown as { id: string; name: string; merchant_name: string | null; user_name: string | null; txn_date: string; user_date: string | null; amount_cents: number; user_amount_cents: number | null; accounts: { name: string; mask: string | null } | null }[]) {
    map.set(t.id, {
      id: t.id,
      display_name: t.user_name ?? t.merchant_name ?? t.name,
      txn_date: t.user_date ?? t.txn_date,
      amount_cents: t.user_amount_cents ?? t.amount_cents,
      account_name: t.accounts?.name ?? "",
      account_mask: t.accounts?.mask ?? null,
    });
  }
  return map;
}

/** The person's pay details, or null if they haven't added any. Never breaks the page it's on. */
export async function getPayProfile(db: SupabaseClient): Promise<PayProfile | null> {
  const { data, error } = await db
    .from("pay_profiles")
    .select("paystub_date, gross_cents, taxes, benefits, benefits_start, k401_provider, k401_pct, match_pct, match_up_to_pct, k401_balance_cents, k401_balance_date, growth_pct")
    .maybeSingle();
  if (error) console.error("pay profile:", error.message);
  return (data as PayProfile | null) ?? null;
}
