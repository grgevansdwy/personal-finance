import Link from "next/link";
import { formatCents } from "@/lib/money";
import { moneyNow, type MoneyAccount, type MoneyRow } from "@/lib/money-now";

function Group({ label, totalCents, rows }: { label: string; totalCents: number; rows: MoneyRow[] }) {
  return (
    <div className="rounded-2xl bg-bg p-4 min-w-0">
      <p className="label">{label}</p>
      <p className="num text-2xl font-semibold mt-1 text-ink">{formatCents(totalCents)}</p>
      {rows.length === 0 ? (
        <p className="text-xs text-muted mt-3">Not connected</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((r) => (
            <li key={r.key} className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate">{r.bank}</span>
                <span className="block text-xs text-muted truncate">{r.detail}</span>
              </span>
              <span className="num shrink-0">{formatCents(r.balanceCents)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MoneyNowCard({ accounts }: { accounts: MoneyAccount[] }) {
  const m = moneyNow(accounts);
  return (
    <section className="card p-5">
      <p className="label">Your money now</p>
      <p className="num text-[2rem] leading-tight font-semibold mt-1 text-ink">{formatCents(m.totalCents)}</p>
      <p className="text-xs text-muted mt-1">Checking, savings and investments, before credit cards and loans.</p>
      <div className="grid gap-3 mt-4 lg:grid-cols-3">
        <Group label="Checking" totalCents={m.checkingCents} rows={m.checking} />
        <Group label="Savings" totalCents={m.savingsCents} rows={m.savings} />
        <Link href="/investments" className="block rounded-2xl bg-bg p-4 min-w-0 hover:bg-surface-2 transition-colors">
          <p className="label">Invested →</p>
          <p className="num text-2xl font-semibold mt-1 text-ink">{formatCents(m.investedCents)}</p>
          <p className="text-xs text-muted mt-3">
            {m.investedCount === 0 ? "Not connected" : `Across ${m.investedCount} account${m.investedCount === 1 ? "" : "s"}`}
          </p>
        </Link>
      </div>
    </section>
  );
}
