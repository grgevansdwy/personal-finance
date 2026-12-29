import type { Kind } from "@/lib/sync/rules";
export type { Kind };

export type Txn = {
  id: string;
  account_id: string;
  plaid_transaction_id: string;
  pending: boolean;
  amount_cents: number;
  txn_date: string;
  posted_date: string | null;
  name: string;
  merchant_name: string | null;
  original_description: string | null;
  user_name: string | null;
  user_date: string | null;
  bank_txn_date: string;
  user_amount_cents: number | null;
  bank_amount_cents: number;
  display_name: string;
  logo_url: string | null;
  pfc_primary: string | null;
  pfc_detailed: string | null;
  auto_kind: Kind;
  auto_category_id: string | null;
  user_kind: Kind | null;
  user_category_id: string | null;
  kind: Kind;
  category_id: string | null;
  notes: string | null;
  reviewed_at: string | null;
  split_cents: number;
  my_amount_cents: number;
  account_name: string;
  account_mask: string | null;
  account_type: string;
  account_subtype: string | null;
  institution_name: string;
};

export type Category = { id: string; name: string; plaid_key: string | null; color: string | null; sort: number };
export type Person = { id: string; name: string; venmo_handle: string | null; phone_or_email: string | null };
export type Split = {
  id: string;
  transaction_id: string | null;
  person_id: string;
  amount_cents: number;
  status: "open" | "requested";
  requested_at: string | null;
  /** The code this was requested with; null while open. */
  request_code: string | null;
  note: string | null;
  created_at: string;
};

export function isCounted(kind: Kind) {
  return kind === "income" || kind === "expense";
}
