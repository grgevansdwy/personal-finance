// Made-up data for the local design preview. Not anyone's real accounts.
import type { OwedRow } from "@/components/OwedList";
import type { CardRow } from "@/lib/networth";
import type { MoneyAccount } from "@/lib/money-now";
import type { PayProfile } from "@/lib/pay";
import type { HoldingRow, InvAccount, SecurityRow } from "@/lib/investments";

export const sampleAccounts: InvAccount[] = [
  { id: "f-401k", name: "Company 401(k)", mask: "6666", subtype: "401k", institution_name: "Fidelity", current_balance_cents: 2_363_198 },
  { id: "f-ira", name: "Rollover IRA", mask: "5555", subtype: "ira", institution_name: "Fidelity", current_balance_cents: 32_076 },
  { id: "rh-roth", name: "Roth IRA", mask: "4410", subtype: "roth", institution_name: "Robinhood", current_balance_cents: 1_254_000 },
  { id: "rh-brk", name: "Individual", mask: "8821", subtype: "brokerage", institution_name: "Robinhood", current_balance_cents: 842_315 },
  { id: "cb", name: "Coinbase", mask: null, subtype: "crypto exchange", institution_name: "Coinbase", current_balance_cents: 120_000 },
];

/** Marcus is left out on purpose, to show the "Not connected" row. */
export const sampleMoney: MoneyAccount[] = [
  { id: "boa-chk", name: "Adv Plus Banking", mask: "1234", type: "depository", subtype: "checking", institution_name: "Bank of America", current_balance_cents: 845_210, is_hidden: false },
  { id: "boa-sav", name: "Advantage Savings", mask: "5678", type: "depository", subtype: "savings", institution_name: "Bank of America", current_balance_cents: 3_254_790, is_hidden: false },
  ...sampleAccounts.map((a) => ({ ...a, type: "investment", is_hidden: false })),
];

const sec = (id: string, ticker: string | null, name: string, type: string): SecurityRow => ({ plaid_security_id: id, ticker, name, type, sector: null });
export const sampleSecurities: SecurityRow[] = [
  sec("voo", "VOO", "Vanguard S&P 500 ETF", "etf"),
  sec("vtsax", "VTSAX", "Vanguard Total Stock Market Index Fund Admiral Shares", "mutual fund"),
  sec("fxaix", "FXAIX", "Fidelity 500 Index Fund", "mutual fund"),
  sec("nvda", "NVDA", "NVIDIA Corp", "equity"),
  sec("aapl", "AAPL", "Apple Inc.", "equity"),
  sec("btc", "BTC", "Bitcoin", "cryptocurrency"),
  sec("tbill", null, "United States Treasury Bill 0.000% 10/31/2026", "fixed income"),
  sec("cash", "CUR:USD", "U S Dollar", "cash"),
];

const h = (account_id: string, plaid_security_id: string, quantity: number, price: number, cost: number | null): HoldingRow => ({
  account_id, plaid_security_id, quantity, price, value_cents: Math.round(quantity * price * 100), cost_basis_cents: cost == null ? null : Math.round(cost * 100),
});
export const sampleHoldings: HoldingRow[] = [
  h("f-401k", "fxaix", 62.3, 210.5, 11_100),
  h("f-401k", "vtsax", 58.1, 145.2, 7_400),
  h("f-401k", "tbill", 10, 94.81, 948.08),
  h("f-401k", "cash", 3_315.2, 1, 3_315.2),
  h("f-ira", "voo", 0.5, 570, 280),
  h("f-ira", "cash", 35.76, 1, 35.76),
  h("rh-roth", "voo", 22, 570, 10_100),
  h("rh-brk", "nvda", 40, 140.5, 2_100),
  h("rh-brk", "aapl", 8, 232.1, 1_500),
  h("rh-brk", "voo", 1.2, 570, 700),
  h("rh-brk", "cash", 238.15, 1, 238.15),
  h("cb", "btc", 0.012, 100_000, 900),
];

const d = (o: Partial<NonNullable<CardRow["details"]>>): NonNullable<CardRow["details"]> => ({
  last_statement_balance_cents: 72_178, last_statement_date: "2026-11-20", minimum_payment_cents: 4_000, next_payment_due_date: "2026-12-15",
  last_payment_cents: null, last_payment_date: null, is_overdue: false, purchase_apr: 24.99, ...o,
});
export const sampleCards: CardRow[] = [
  { id: "1", name: "Customized Cash Rewards", mask: "6842", institution_name: "Bank of America", current_balance_cents: 72_178, credit_limit_cents: 500_000, autopay: "statement", autopay_fixed_cents: null, details: d({}) },
  { id: "2", name: "Blue Cash Preferred®", mask: "2004", institution_name: "American Express", current_balance_cents: 26_178, credit_limit_cents: 1_200_000, autopay: "unknown", autopay_fixed_cents: null, details: d({ last_statement_balance_cents: 31_000, last_payment_cents: 31_000, last_payment_date: "2026-12-01", next_payment_due_date: "2026-12-22" }) },
  { id: "3", name: "Freedom Unlimited", mask: "1180", institution_name: "Chase", current_balance_cents: 9_050, credit_limit_cents: 300_000, autopay: "minimum", autopay_fixed_cents: null, details: d({ last_statement_balance_cents: 45_000, next_payment_due_date: "2026-12-13", minimum_payment_cents: 3_500 }) },
  { id: "4", name: "Blue Cash Everyday®", mask: "4003", institution_name: "American Express", current_balance_cents: 11_866, credit_limit_cents: 400_000, autopay: "off", autopay_fixed_cents: null, details: null },
];

export const sampleToday = "2026-12-11";

/** 60 days of gently rising net worth. */
export const sampleHistory = Array.from({ length: 60 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 9, 13 + i)).toISOString().slice(0, 10);
  return { date, netWorthCents: 8_200_000 + i * 21_000 + Math.round(Math.sin(i / 4) * 60_000) };
});

const owed = (id: string, person: string, code: string, cents: number, name: string, requested = false): OwedRow => ({
  id, person_id: person, person_name: person, person_code: code, request_code: requested ? code : null, amount_cents: cents,
  requested_at: requested ? "2026-12-08T20:00:00Z" : null, txn: { display_name: name, txn_date: "2026-12-06", amount_cents: -cents * 2 },
});
export const sampleOwed: OwedRow[] = [
  owed("o1", "Alex", "K7M4QX", 4_250, "Dinner place"),
  owed("o2", "Alex", "K7M4QX", 1_800, "Movie tickets"),
  owed("o3", "Christopher Montgomery", "R9WT3H", 2_600, "Groceries"),
];
export const sampleRequested: OwedRow[] = [owed("r1", "Alex", "B5NP8C", 3_100, "Concert", true)];

export const samplePay: PayProfile = {
  paystub_date: "2027-01-15", gross_cents: 300_000,
  taxes: [
    { label: "Federal income tax", detail: "", cents: 29_500 },
    { label: "Social Security", detail: "", cents: 18_600 },
    { label: "Medicare", detail: "", cents: 4_350 },
  ],
  benefits: [
    { label: "Medical", detail: "Example Health Gold 1000 PPO · deductible $1,000", cents: 12_000 },
    { label: "Dental", detail: "Example Dental", cents: 900 },
    { label: "Vision", detail: "Example Vision", cents: 200 },
  ],
  benefits_start: "2027-01-01",
  k401_provider: "Example Retirement", k401_pct: 5, match_pct: 50, match_up_to_pct: 6,
  k401_balance_cents: 150_000, k401_balance_date: "2026-12-31", growth_pct: 7,
};
