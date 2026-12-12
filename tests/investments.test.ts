import { describe, expect, it } from "vitest";
import { accountKind, assetType, buildPortfolio, displayTicker, type HoldingRow, type InvAccount, type SecurityRow } from "@/lib/investments";
import { investmentsStatusFor, mapHoldings } from "@/lib/plaid/investments";
import type { Holding, Security } from "plaid/legacy";

describe("accountKind", () => {
  it("maps Plaid subtypes", () => {
    expect(accountKind("roth")).toEqual({ group: "Retirement", label: "Roth IRA", tax: "Tax-free" });
    expect(accountKind("401k").label).toBe("401(k)");
    expect(accountKind("roth 401k").label).toBe("Roth 401(k)");
    expect(accountKind("ira").label).toBe("Traditional IRA");
    expect(accountKind("brokerage")).toEqual({ group: "Brokerage", label: "Brokerage", tax: "Taxable" });
    expect(accountKind("crypto exchange").group).toBe("Crypto");
    expect(accountKind("hsa").group).toBe("Health");
    expect(accountKind("529").group).toBe("Education");
  });
  it("falls back to the account name when the subtype is missing or generic", () => {
    expect(accountKind(null, "Robinhood Roth IRA").label).toBe("Roth IRA");
    expect(accountKind("other", "Fidelity 401(k) Plan").label).toBe("401(k)");
    expect(accountKind(undefined, "Rollover IRA").label).toBe("Traditional IRA");
    expect(accountKind(null, "Individual").group).toBe("Brokerage");
    expect(accountKind("variable annuity", "Annuity")).toEqual({ group: "Other", label: "Variable Annuity", tax: null });
  });
});

describe("assetType / displayTicker", () => {
  it("maps security types", () => {
    expect(assetType("equity")).toBe("Stock");
    expect(assetType("etf")).toBe("ETF");
    expect(assetType("mutual fund")).toBe("Fund");
    expect(assetType("cryptocurrency")).toBe("Crypto");
    expect(assetType("fixed income")).toBe("Bond");
    expect(assetType("derivative")).toBe("Option");
    expect(assetType("cash")).toBe("Cash");
    expect(assetType(null)).toBe("Other");
  });
  it("hides Plaid's CUR: cash tickers", () => {
    expect(displayTicker("CUR:USD", "Cash")).toBe("Cash");
    expect(displayTicker("voo", "ETF")).toBe("VOO");
    expect(displayTicker(null, "Fund")).toBe("");
  });
});

const acct = (id: string, subtype: string, name: string, bal: number | null = null): InvAccount => ({
  id, name, mask: "1234", subtype, institution_name: "Broker", current_balance_cents: bal,
});
const sec = (id: string, ticker: string | null, type: string, name = ticker ?? id): SecurityRow => ({ plaid_security_id: id, ticker, name, type, sector: null });
const hold = (account_id: string, plaid_security_id: string, quantity: number, value_cents: number, cost_basis_cents: number | null, price: number | null = null): HoldingRow => ({
  account_id, plaid_security_id, quantity, value_cents, cost_basis_cents, price,
});

describe("buildPortfolio", () => {
  const accounts = [acct("roth", "roth", "Roth IRA"), acct("brk", "brokerage", "Individual"), acct("k", "401k", "401(k)", 50_000_00)];
  const securities = [sec("s-voo", "VOO", "etf"), sec("s-aapl", "AAPL", "equity"), sec("s-cash", "CUR:USD", "cash", "U S Dollar"), sec("s-voo2", "voo", "etf")];
  const holdings = [
    hold("roth", "s-voo", 10, 5_000_00, 4_000_00, 500),
    hold("brk", "s-voo2", 2, 1_000_00, 1_200_00, 500), // same ticker, other account, different Plaid id
    hold("brk", "s-aapl", 5, 1_000_00, null, 200), // no cost basis
    hold("brk", "s-cash", 300, 300_00, 300_00),
  ];
  const p = buildPortfolio(accounts, holdings, securities);

  it("totals holdings, and uses the balance for accounts without holdings", () => {
    expect(p.totalCents).toBe(5_000_00 + 1_000_00 + 1_000_00 + 300_00 + 50_000_00);
    expect(p.holdingsCents).toBe(7_300_00);
    expect(p.accounts.find((a) => a.id === "k")).toMatchObject({ valueCents: 50_000_00, holdingsCents: 0, hasHoldings: false, holdingsCount: 0 });
  });

  it("uses the reported balance as the account value, so it matches net worth", () => {
    const q = buildPortfolio([acct("x", "401k", "401(k)", 4_900_00)], [hold("x", "s-voo", 10, 5_000_00, 4_000_00)], securities);
    expect(q.accounts[0]).toMatchObject({ valueCents: 4_900_00, holdingsCents: 5_000_00 });
    expect(q.totalCents).toBe(4_900_00);
    expect(q.positions[0].share).toBe(1);
  });

  it("combines the same ticker across accounts", () => {
    const voo = p.positions.find((x) => x.ticker === "VOO")!;
    expect(voo.quantity).toBe(12);
    expect(voo.valueCents).toBe(6_000_00);
    expect(voo.costCents).toBe(5_200_00);
    expect(voo.gainCents).toBe(800_00);
    expect(voo.gainPct).toBeCloseTo(800 / 5200);
    expect(voo.accounts.map((a) => a.accountId).sort()).toEqual(["brk", "roth"]);
  });

  it("leaves gain empty without cost basis, and for cash", () => {
    expect(p.positions.find((x) => x.ticker === "AAPL")!.gainCents).toBeNull();
    const cash = p.positions.find((x) => x.assetType === "Cash")!;
    expect(cash.ticker).toBe("Cash");
    expect(cash.gainCents).toBeNull();
  });

  it("totals the gain only over positions with a cost basis", () => {
    expect(p.gainCents).toBe(800_00);
    expect(p.gainPct).toBeCloseTo(800 / 5200);
    expect(p.gainCoverage).toBeCloseTo(6_000_00 / 7_300_00);
  });

  it("per-account gain needs every non-cash lot to have a cost basis", () => {
    expect(p.accounts.find((a) => a.id === "roth")!.gainCents).toBe(1_000_00);
    expect(p.accounts.find((a) => a.id === "brk")!.gainCents).toBeNull();
  });

  it("groups accounts and asset types with shares that add up to 100%", () => {
    expect(p.groups.map((g) => g.group)).toEqual(["Retirement", "Brokerage"]);
    expect(p.groups.reduce((x, g) => x + g.share, 0)).toBeCloseTo(1);
    expect(p.positions.reduce((x, g) => x + g.share, 0)).toBeCloseTo(1);
    expect(p.assets.reduce((x, a) => x + a.share, 0)).toBeCloseTo(1);
    expect(p.assets.map((a) => a.type)).toEqual(["Stock", "ETF", "Cash"]);
    expect(p.positions[0].valueCents).toBeGreaterThanOrEqual(p.positions[1].valueCents);
  });

  it("ignores holdings of accounts that aren't listed (e.g. hidden)", () => {
    const q = buildPortfolio([accounts[0]], holdings, securities);
    expect(q.totalCents).toBe(5_000_00);
  });

  it("handles an empty portfolio", () => {
    const e = buildPortfolio([], [], []);
    expect(e).toMatchObject({ totalCents: 0, gainCents: null, gainPct: null, positions: [], groups: [] });
  });
});

describe("mapHoldings", () => {
  const h = (o: Partial<Holding>): Holding =>
    ({ account_id: "pa1", security_id: "ps1", quantity: 1, institution_price: 10, institution_value: 10, cost_basis: 8, iso_currency_code: "USD", institution_price_as_of: "2026-12-10", ...o }) as Holding;
  const s = { security_id: "ps1", ticker_symbol: "VTI", name: "Vanguard Total", type: "etf", close_price: 300.5, close_price_as_of: "2026-12-10", is_cash_equivalent: false, iso_currency_code: "USD" } as Security;

  it("maps rows, converts to cents, and skips unknown accounts", () => {
    const r = mapHoldings("u1", new Map([["pa1", "a1"]]), [h({}), h({ account_id: "other" })], [s]);
    expect(r.holdings).toEqual([
      { user_id: "u1", account_id: "a1", plaid_security_id: "ps1", quantity: 1, price: 10, price_as_of: "2026-12-10", value_cents: 1000, cost_basis_cents: 800, iso_currency_code: "USD" },
    ]);
    expect(r.securities[0]).toMatchObject({ user_id: "u1", plaid_security_id: "ps1", ticker: "VTI", type: "etf", close_price: 300.5 });
  });

  it("combines lots of the same security in one account", () => {
    const r = mapHoldings("u1", new Map([["pa1", "a1"]]), [h({ quantity: 1, institution_value: 10, cost_basis: 8 }), h({ quantity: 2, institution_value: 20, cost_basis: 15 })], [s]);
    expect(r.holdings).toHaveLength(1);
    expect(r.holdings[0]).toMatchObject({ quantity: 3, value_cents: 3000, cost_basis_cents: 2300 });
  });

  it("keeps cost basis unknown if any lot lacks it, and computes value when missing", () => {
    const r = mapHoldings("u1", new Map([["pa1", "a1"]]), [h({ cost_basis: null }), h({ quantity: 2, institution_value: null as never, institution_price: 10, cost_basis: 15 })], [s]);
    expect(r.holdings[0]).toMatchObject({ quantity: 3, value_cents: 3000, cost_basis_cents: null });
  });
});

describe("investmentsStatusFor", () => {
  it("maps Plaid error codes", () => {
    expect(investmentsStatusFor("ADDITIONAL_CONSENT_REQUIRED")).toBe("needs_consent");
    expect(investmentsStatusFor("NO_INVESTMENT_ACCOUNTS")).toBe("unsupported");
    expect(investmentsStatusFor("INVALID_PRODUCT")).toBe("not_enabled");
    expect(investmentsStatusFor("PRODUCT_NOT_READY")).toBe("pending");
    expect(investmentsStatusFor("SOMETHING_ELSE")).toBe("error");
  });
});

import { INTRO_VERSION, shouldShowIntro } from "@/lib/intro";
describe("shouldShowIntro", () => {
  it("shows once to non-owners, never to the owner", () => {
    expect(shouldShowIntro(0, false)).toBe(true);
    expect(shouldShowIntro(undefined, false)).toBe(true);
    expect(shouldShowIntro(INTRO_VERSION, false)).toBe(false);
    expect(shouldShowIntro(0, true)).toBe(false);
  });
});
