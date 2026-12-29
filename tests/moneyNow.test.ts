import { describe, expect, it } from "vitest";
import { moneyNow, type MoneyAccount } from "@/lib/money-now";
import { netWorthOf } from "@/lib/networth";

const acct = (id: string, bank: string, type: string, subtype: string | null, bal: number | null, hidden = false): MoneyAccount => ({
  id, name: id, mask: "1234", type, subtype, institution_name: bank, current_balance_cents: bal, is_hidden: hidden,
});

describe("moneyNow", () => {
  it("shows zeros, with both savings accounts listed, when nothing is connected", () => {
    const m = moneyNow([]);
    expect(m).toMatchObject({ checkingCents: 0, savingsCents: 0, investedCents: 0, totalCents: 0, checking: [] });
    expect(m.savings.map((r) => [r.bank, r.detail, r.balanceCents])).toEqual([
      ["Bank of America", "Not connected", 0],
      ["Marcus by Goldman Sachs", "Not connected", 0],
    ]);
  });

  it("splits accounts and agrees with net worth before debts", () => {
    const accounts = [
      acct("chk", "Bank of America", "depository", "checking", 1_000_00),
      acct("sav", "Bank of America", "depository", "savings", 2_000_00),
      acct("osa", "Marcus by Goldman Sachs", "depository", "savings", 3_000_00),
      acct("cma", "Fidelity", "depository", "cash management", 50_00),
      acct("ira", "Fidelity", "investment", "ira", 4_000_00),
      acct("card", "Bank of America", "credit", "credit card", 500_00),
      acct("loan", "Bank of America", "loan", "auto", 900_00),
      acct("hid", "Chase", "depository", "checking", 9_999_00, true),
    ];
    const m = moneyNow(accounts);
    expect(m).toMatchObject({ checkingCents: 1_050_00, savingsCents: 5_000_00, investedCents: 4_000_00, investedCount: 1 });
    expect(m.savings.map((r) => r.key)).toEqual(["sav", "osa"]);
    expect(m.totalCents).toBe(netWorthOf(accounts).assetsCents);
  });

  it("only fills in the missing bank, and says when an account is hidden or has no balance", () => {
    const m = moneyNow([
      acct("sav", "Bank of America", "depository", "savings", null),
      acct("osa", "Marcus by Goldman Sachs", "depository", "savings", 3_000_00, true),
    ]);
    expect(m.savings.map((r) => r.detail)).toEqual(["Balance not available yet", "Hidden in Connections"]);
    expect(m.savingsCents).toBe(0);
  });
});
