import { plaidAmountToCents } from "@/lib/money";
import { applyRules, type Kind, type Rule } from "@/lib/sync/rules";

/** The subset of a Plaid transaction we use (works with the SDK type). */
export type PlaidTxn = {
  transaction_id: string;
  account_id: string;
  pending_transaction_id?: string | null;
  pending: boolean;
  amount: number;
  iso_currency_code?: string | null;
  date: string;
  authorized_date?: string | null;
  name?: string | null;
  merchant_name?: string | null;
  original_description?: string | null;
  payment_channel?: string | null;
  logo_url?: string | null;
  personal_finance_category?: { primary: string; detailed: string; confidence_level?: string | null } | null;
};

export type MappedRow = {
  plaid_transaction_id: string;
  plaid_account_id: string;
  pending_transaction_id: string | null;
  pending: boolean;
  amount_cents: number;
  iso_currency_code: string;
  txn_date: string;
  posted_date: string;
  name: string;
  merchant_name: string | null;
  original_description: string | null;
  payment_channel: string | null;
  logo_url: string | null;
  pfc_primary: string | null;
  pfc_detailed: string | null;
  pfc_confidence: string | null;
  auto_category_id: string | null;
  auto_kind: Kind;
  raw: unknown;
};

const KNOWN_PRIMARY = new Set([
  "INCOME", "FOOD_AND_DRINK", "GENERAL_MERCHANDISE", "TRANSPORTATION", "TRAVEL", "ENTERTAINMENT",
  "PERSONAL_CARE", "MEDICAL", "RENT_AND_UTILITIES", "HOME_IMPROVEMENT", "GENERAL_SERVICES",
  "GOVERNMENT_AND_NON_PROFIT", "LOAN_PAYMENTS", "BANK_FEES",
]);

const P2P = /\b(zelle|venmo|cash app|paypal|apple cash)\b/;

/** Which of our seeded categories (by plaid_key) a Plaid PFC maps to. */
export function categoryKeyFor(primary: string | null, detailed: string | null): string {
  const p = primary ?? "";
  const d = detailed ?? "";
  if (d.includes("GROCERIES")) return "GROCERIES";
  if (p === "INCOME") return "INCOME";
  if (d.includes("INVESTMENT") || d.includes("RETIREMENT")) return "INVESTMENTS";
  if (p === "TRANSFER_IN" || p === "TRANSFER_OUT" || p === "LOAN_DISBURSEMENTS") return "TRANSFER";
  if (p === "LOAN_PAYMENTS" && d.includes("CREDIT_CARD")) return "TRANSFER";
  if (KNOWN_PRIMARY.has(p)) return p;
  return "OTHER";
}

export type AccountInfo = { type: string; subtype: string | null };

/** Default "how does this count" before user rules. */
export function deriveKind(t: {
  amount_cents: number;
  text: string;
  pfc_primary: string | null;
  pfc_detailed: string | null;
  account: AccountInfo | undefined;
}): Kind {
  const p = t.pfc_primary ?? "";
  const d = t.pfc_detailed ?? "";
  const inflow = t.amount_cents > 0;
  const isCredit = t.account?.type === "credit";

  // Credit card payments: from checking (outflow) and as received on the card (inflow).
  if (d.includes("CREDIT_CARD_PAYMENT") || (p === "LOAN_PAYMENTS" && d.includes("CREDIT_CARD"))) return "transfer";
  if (isCredit && inflow && (p === "TRANSFER_IN" || p === "LOAN_PAYMENTS" || /payment|autopay|thank you/.test(t.text))) {
    return "transfer";
  }

  // Money from friends over Zelle = paying me back for splits.
  if (inflow && /\bzelle\b/.test(t.text)) return "excluded";

  // Investments / retirement contributions are neither income nor spending.
  if (d.includes("INVESTMENT") || d.includes("RETIREMENT")) return "excluded";

  // Plaid-labelled transfers between my accounts (not person-to-person apps).
  if ((p === "TRANSFER_IN" || p === "TRANSFER_OUT") && !P2P.test(t.text)) {
    if (/ACCOUNT_TRANSFER|SAVINGS/.test(d)) return "transfer";
  }

  return inflow ? "income" : "expense";
}

export function mapTransaction(
  t: PlaidTxn,
  ctx: { categoryIdByKey: Map<string, string>; rules: Rule[]; accounts: Map<string, AccountInfo> },
): MappedRow {
  const amount_cents = plaidAmountToCents(t.amount);
  const name = t.name || t.merchant_name || t.original_description || "Unknown";
  const pfc_primary = t.personal_finance_category?.primary ?? null;
  const pfc_detailed = t.personal_finance_category?.detailed ?? null;
  const text = [name, t.merchant_name ?? "", t.original_description ?? ""].join(" ").toLowerCase();

  const plaidKind = deriveKind({ amount_cents, text, pfc_primary, pfc_detailed, account: ctx.accounts.get(t.account_id) });
  const plaidCategory = ctx.categoryIdByKey.get(categoryKeyFor(pfc_primary, pfc_detailed))
    ?? ctx.categoryIdByKey.get("OTHER") ?? null;

  const ruled = applyRules(ctx.rules, { name, merchant_name: t.merchant_name ?? null, original_description: t.original_description ?? null });

  return {
    plaid_transaction_id: t.transaction_id,
    plaid_account_id: t.account_id,
    pending_transaction_id: t.pending_transaction_id ?? null,
    pending: t.pending,
    amount_cents,
    iso_currency_code: t.iso_currency_code ?? "USD",
    txn_date: t.authorized_date ?? t.date,
    posted_date: t.date,
    name,
    merchant_name: t.merchant_name ?? null,
    original_description: t.original_description ?? null,
    payment_channel: t.payment_channel ?? null,
    logo_url: t.logo_url ?? null,
    pfc_primary,
    pfc_detailed,
    pfc_confidence: t.personal_finance_category?.confidence_level ?? null,
    auto_category_id: ruled.categoryId ?? plaidCategory,
    auto_kind: ruled.kind ?? plaidKind,
    raw: t,
  };
}
