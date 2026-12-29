// "Your money now": what you have today, split into checking, savings and invested. Pure functions.
import { isLiability, type BalanceAccount } from "@/lib/networth";

export type MoneyAccount = BalanceAccount & {
  name: string;
  mask: string | null;
  subtype: string | null;
  institution_name: string;
};

export type MoneyRow = { key: string; bank: string; detail: string; balanceCents: number };

/** Savings accounts that are always listed, at $0 until they're connected. */
const EXPECTED_SAVINGS = [
  { bank: "Bank of America", match: /bank of america|\bbofa\b/i },
  { bank: "Marcus by Goldman Sachs", match: /marcus|goldman/i },
];

const SAVINGS_SUBTYPES = new Set(["savings", "money market", "cd", "hsa"]);

/**
 * Every visible asset lands in exactly one group, so the total always equals net worth
 * before debts. Cash that isn't savings (checking, cash management, ...) is checking.
 */
export function moneyNow(accounts: MoneyAccount[]) {
  const assets = accounts.filter((a) => !isLiability(a.type));
  const visible = assets.filter((a) => !a.is_hidden);
  const invested = visible.filter((a) => a.type === "investment");
  const isSavings = (a: MoneyAccount) => a.type !== "investment" && SAVINGS_SUBTYPES.has(a.subtype ?? "");
  const row = (a: MoneyAccount): MoneyRow => ({
    key: a.id,
    bank: a.institution_name,
    detail: a.current_balance_cents == null ? "Balance not available yet" : `${a.name}${a.mask ? ` ··${a.mask}` : ""}`,
    balanceCents: a.current_balance_cents ?? 0,
  });
  const byBank = (a: MoneyRow, b: MoneyRow) => a.bank.localeCompare(b.bank) || a.detail.localeCompare(b.detail);

  const checking = visible.filter((a) => a.type !== "investment" && !isSavings(a)).map(row).sort(byBank);
  const savings = visible.filter(isSavings).map(row);
  for (const e of EXPECTED_SAVINGS) {
    if (savings.some((r) => e.match.test(r.bank))) continue;
    const hidden = assets.some((a) => a.is_hidden && isSavings(a) && e.match.test(a.institution_name));
    savings.push({ key: e.bank, bank: e.bank, detail: hidden ? "Hidden in Connections" : "Not connected", balanceCents: 0 });
  }
  savings.sort(byBank);

  const sum = (rows: { balanceCents: number }[]) => rows.reduce((t, r) => t + r.balanceCents, 0);
  const checkingCents = sum(checking);
  const savingsCents = sum(savings);
  const investedCents = sum(invested.map(row));
  return {
    checking,
    savings,
    checkingCents,
    savingsCents,
    investedCents,
    investedCount: invested.length,
    totalCents: checkingCents + savingsCents + investedCents,
  };
}
