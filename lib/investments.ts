// Investment account types, security types, and portfolio math. Pure functions only.

export type AccountGroup = "Retirement" | "Brokerage" | "Crypto" | "Education" | "Health" | "Other";
export type TaxTreatment = "Tax-free" | "Tax-deferred" | "Taxable" | null;
export type AccountKind = { group: AccountGroup; label: string; tax: TaxTreatment };

export const GROUP_ORDER: AccountGroup[] = ["Retirement", "Brokerage", "Crypto", "Education", "Health", "Other"];

const SUBTYPES: Record<string, AccountKind> = {
  "roth": { group: "Retirement", label: "Roth IRA", tax: "Tax-free" },
  "roth 401k": { group: "Retirement", label: "Roth 401(k)", tax: "Tax-free" },
  "401k": { group: "Retirement", label: "401(k)", tax: "Tax-deferred" },
  "401a": { group: "Retirement", label: "401(a)", tax: "Tax-deferred" },
  "403b": { group: "Retirement", label: "403(b)", tax: "Tax-deferred" },
  "457b": { group: "Retirement", label: "457(b)", tax: "Tax-deferred" },
  "ira": { group: "Retirement", label: "Traditional IRA", tax: "Tax-deferred" },
  "sep ira": { group: "Retirement", label: "SEP IRA", tax: "Tax-deferred" },
  "simple ira": { group: "Retirement", label: "SIMPLE IRA", tax: "Tax-deferred" },
  "sarsep": { group: "Retirement", label: "SARSEP", tax: "Tax-deferred" },
  "keogh": { group: "Retirement", label: "Keogh", tax: "Tax-deferred" },
  "pension": { group: "Retirement", label: "Pension", tax: "Tax-deferred" },
  "profit sharing plan": { group: "Retirement", label: "Profit sharing", tax: "Tax-deferred" },
  "retirement": { group: "Retirement", label: "Retirement", tax: "Tax-deferred" },
  "thrift savings plan": { group: "Retirement", label: "TSP", tax: "Tax-deferred" },
  "brokerage": { group: "Brokerage", label: "Brokerage", tax: "Taxable" },
  "non-taxable brokerage account": { group: "Brokerage", label: "Brokerage", tax: "Tax-free" },
  "stock plan": { group: "Brokerage", label: "Stock plan", tax: "Taxable" },
  "trust": { group: "Brokerage", label: "Trust", tax: "Taxable" },
  "ugma": { group: "Brokerage", label: "UGMA", tax: "Taxable" },
  "utma": { group: "Brokerage", label: "UTMA", tax: "Taxable" },
  "crypto exchange": { group: "Crypto", label: "Crypto", tax: "Taxable" },
  "non-custodial wallet": { group: "Crypto", label: "Crypto wallet", tax: "Taxable" },
  "529": { group: "Education", label: "529", tax: "Tax-free" },
  "education savings account": { group: "Education", label: "Education savings", tax: "Tax-free" },
  "hsa": { group: "Health", label: "HSA", tax: "Tax-free" },
  "health reimbursement arrangement": { group: "Health", label: "HRA", tax: "Tax-free" },
};

/** What kind of investment account this is, from Plaid's subtype (falling back to its name). */
export function accountKind(subtype: string | null | undefined, name = ""): AccountKind {
  const s = (subtype ?? "").toLowerCase().trim();
  if (SUBTYPES[s]) return SUBTYPES[s];
  const n = name.toLowerCase();
  if (/roth/.test(n)) return /401/.test(n) ? SUBTYPES["roth 401k"] : SUBTYPES["roth"];
  if (/401\s*\(?k/.test(n)) return SUBTYPES["401k"];
  if (/403\s*\(?b/.test(n)) return SUBTYPES["403b"];
  if (/\bsep\b/.test(n)) return SUBTYPES["sep ira"];
  if (/\bira\b|rollover/.test(n)) return SUBTYPES["ira"];
  if (/\bhsa\b|health savings/.test(n)) return SUBTYPES["hsa"];
  if (/529/.test(n)) return SUBTYPES["529"];
  if (/crypto|bitcoin|wallet/.test(n)) return SUBTYPES["crypto exchange"];
  if (/brokerage|individual|joint|invest/.test(n)) return SUBTYPES["brokerage"];
  return { group: "Other", label: subtype ? titleCase(subtype) : "Investment", tax: null };
}

function titleCase(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export type AssetType = "Stock" | "ETF" | "Fund" | "Crypto" | "Bond" | "Option" | "Cash" | "Other";
export const ASSET_ORDER: AssetType[] = ["Stock", "ETF", "Fund", "Crypto", "Bond", "Option", "Cash", "Other"];

/** Friendly asset type from Plaid's security type. */
export function assetType(type: string | null | undefined): AssetType {
  switch ((type ?? "").toLowerCase()) {
    case "equity":
      return "Stock";
    case "etf":
      return "ETF";
    case "mutual fund":
      return "Fund";
    case "cryptocurrency":
      return "Crypto";
    case "fixed income":
      return "Bond";
    case "derivative":
      return "Option";
    case "cash":
      return "Cash";
    default:
      return "Other";
  }
}

/**
 * Symbol to show. Plaid shows cash as "CUR:USD" (shown as "Cash"), and many 401(k) funds
 * have no ticker at all (empty string: the UI shows the fund name instead).
 */
export function displayTicker(ticker: string | null | undefined, type: AssetType): string {
  if (type === "Cash") return "Cash";
  if (ticker && !ticker.startsWith("CUR:")) return ticker.toUpperCase();
  return "";
}

// ---------------------------------------------------------------------------
// portfolio
// ---------------------------------------------------------------------------

export type InvAccount = {
  id: string;
  name: string;
  mask: string | null;
  subtype: string | null;
  institution_name: string;
  current_balance_cents: number | null;
  /** Worked out by the app, not reported by a bank. */
  estimated?: boolean;
};
export type HoldingRow = {
  account_id: string;
  plaid_security_id: string;
  quantity: number;
  price: number | null;
  value_cents: number;
  cost_basis_cents: number | null;
};
export type SecurityRow = {
  plaid_security_id: string;
  ticker: string | null;
  name: string | null;
  type: string | null;
  sector: string | null;
};

export type Position = {
  key: string;
  ticker: string;
  name: string;
  assetType: AssetType;
  sector: string | null;
  quantity: number;
  price: number | null;
  valueCents: number;
  /** Cost basis of the lots where it's known. */
  costCents: number | null;
  /** True when every lot has a cost basis, so the gain is complete. */
  costComplete: boolean;
  gainCents: number | null;
  gainPct: number | null;
  share: number;
  accounts: { accountId: string; quantity: number; valueCents: number }[];
};

export type AccountSummary = InvAccount & {
  kind: AccountKind;
  /** The account's value: the bank-reported balance (same number net worth uses), else the holdings total. */
  valueCents: number;
  /** Sum of the holdings Plaid listed for this account. */
  holdingsCents: number;
  costCents: number | null;
  gainCents: number | null;
  holdingsCount: number;
  hasHoldings: boolean;
};

function gainOf(valueCents: number, costCents: number | null, assetType: AssetType) {
  if (assetType === "Cash" || costCents == null || costCents <= 0) return { gainCents: null, gainPct: null };
  const g = valueCents - costCents;
  return { gainCents: g, gainPct: g / costCents };
}

/**
 * Combine holdings across accounts into positions (one per security), plus per-account and
 * per-group totals. An account's value is its reported balance, so it always matches net
 * worth; holdings only break it down (some 401(k) providers share just the total, and a
 * broker's holdings can lag its balance slightly). Position shares are of the holdings total.
 */
export function buildPortfolio(accounts: InvAccount[], holdings: HoldingRow[], securities: SecurityRow[]) {
  const sec = new Map(securities.map((s) => [s.plaid_security_id, s]));
  const acctIds = new Set(accounts.map((a) => a.id));
  const live = holdings.filter((h) => acctIds.has(h.account_id));

  // Positions keyed by ticker when there is one (same stock in two accounts), else security id.
  const byKey = new Map<string, Position>();
  for (const h of live) {
    const s = sec.get(h.plaid_security_id);
    const type = assetType(s?.type);
    const ticker = displayTicker(s?.ticker, type);
    const key = type === "Cash" ? "cash" : s?.ticker && !s.ticker.startsWith("CUR:") ? `t:${s.ticker.toUpperCase()}` : `s:${h.plaid_security_id}`;
    let p = byKey.get(key);
    if (!p) {
      p = {
        key, ticker, name: type === "Cash" ? "Cash and sweep" : s?.name ?? (ticker || "Unknown holding"), assetType: type, sector: s?.sector ?? null,
        quantity: 0, price: null, valueCents: 0, costCents: null, costComplete: true, gainCents: null, gainPct: null, share: 0, accounts: [],
      };
      byKey.set(key, p);
    }
    p.quantity += h.quantity;
    p.valueCents += h.value_cents;
    if (h.price != null) p.price = h.price;
    if (h.cost_basis_cents == null) p.costComplete = false;
    else p.costCents = (p.costCents ?? 0) + h.cost_basis_cents;
    const pa = p.accounts.find((x) => x.accountId === h.account_id);
    if (pa) { pa.quantity += h.quantity; pa.valueCents += h.value_cents; }
    else p.accounts.push({ accountId: h.account_id, quantity: h.quantity, valueCents: h.value_cents });
  }

  const summaries: AccountSummary[] = accounts.map((a) => {
    const hs = live.filter((h) => h.account_id === a.id);
    const hasHoldings = hs.length > 0;
    const holdingsCents = hs.reduce((x, h) => x + h.value_cents, 0);
    const valueCents = a.current_balance_cents ?? holdingsCents;
    const nonCash = hs.filter((h) => assetType(sec.get(h.plaid_security_id)?.type) !== "Cash");
    const costKnown = nonCash.length > 0 && nonCash.every((h) => h.cost_basis_cents != null);
    const costCents = costKnown ? nonCash.reduce((x, h) => x + h.cost_basis_cents!, 0) : null;
    const nonCashValue = nonCash.reduce((x, h) => x + h.value_cents, 0);
    return {
      ...a,
      kind: accountKind(a.subtype, a.name),
      valueCents,
      holdingsCents,
      costCents,
      gainCents: costCents != null ? nonCashValue - costCents : null,
      holdingsCount: hs.length,
      hasHoldings,
    };
  });

  const totalCents = summaries.reduce((x, a) => x + a.valueCents, 0);
  const holdingsTotal = summaries.reduce((x, a) => x + a.holdingsCents, 0);
  const positions = [...byKey.values()]
    .map((p) => ({
      ...p,
      ...gainOf(p.valueCents, p.costComplete ? p.costCents : null, p.assetType),
      share: holdingsTotal > 0 ? p.valueCents / holdingsTotal : 0,
    }))
    .sort((a, b) => b.valueCents - a.valueCents);

  const groups = GROUP_ORDER.map((g) => {
    const accts = summaries.filter((a) => a.kind.group === g);
    const valueCents = accts.reduce((x, a) => x + a.valueCents, 0);
    return { group: g, valueCents, share: totalCents > 0 ? valueCents / totalCents : 0, accounts: accts.sort((a, b) => b.valueCents - a.valueCents) };
  }).filter((g) => g.accounts.length > 0);

  const assets = ASSET_ORDER.map((t) => {
    const valueCents = positions.filter((p) => p.assetType === t).reduce((x, p) => x + p.valueCents, 0);
    return { type: t, valueCents, share: holdingsTotal > 0 ? valueCents / holdingsTotal : 0 };
  }).filter((a) => a.valueCents !== 0);

  // Total gain over positions with a full cost basis (cash excluded).
  const withCost = positions.filter((p) => p.gainCents != null);
  const investedCents = withCost.reduce((x, p) => x + (p.costCents ?? 0), 0);
  const gainCents = withCost.reduce((x, p) => x + (p.gainCents ?? 0), 0);

  return {
    totalCents,
    gainCents: withCost.length ? gainCents : null,
    gainPct: investedCents > 0 ? gainCents / investedCents : null,
    holdingsCents: holdingsTotal,
    gainCoverage: holdingsTotal > 0 ? withCost.reduce((x, p) => x + p.valueCents, 0) / holdingsTotal : 0,
    positions,
    accounts: summaries,
    groups,
    assets,
  };
}

export type Portfolio = ReturnType<typeof buildPortfolio>;
