import Link from "next/link";
import { formatCents } from "@/lib/money";
import { shortDate } from "@/lib/dates";

type Point = { date: string; netWorthCents: number };

function Sparkline({ points }: { points: Point[] }) {
  if (points.length < 2) return null;
  const w = 320;
  const h = 72;
  const vals = points.map((p) => p.netWorthCents);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * w, h - 6 - ((p.netWorthCents - min) / span) * (h - 12)] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[72px]" preserveAspectRatio="none" role="img" aria-label="Net worth over time">
      <path d={`${line} L${w},${h} L0,${h} Z`} fill="var(--p-brand-soft)" />
      <path d={line} fill="none" stroke="var(--p-brand)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

export function NetWorthCard({
  netWorthCents,
  cashCents,
  investmentsCents,
  liabilitiesCents,
  history,
}: {
  netWorthCents: number;
  cashCents: number;
  investmentsCents: number;
  liabilitiesCents: number;
  history: Point[];
}) {
  // Compare with ~30 days ago, or the oldest snapshot if history is shorter.
  const base = history.length > 1 ? history[Math.max(0, history.length - 31)] : null;
  const diff = base ? netWorthCents - base.netWorthCents : 0;
  return (
    <section className="card p-5 flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="label">Net worth</p>
          <p className="num text-[2rem] leading-tight font-semibold mt-1 text-ink">{formatCents(netWorthCents)}</p>
        </div>
        {base && (
          <span className="text-xs text-muted text-right">
            <span className={`badge ${diff >= 0 ? "chip-up" : "chip-down"}`}>
              {diff >= 0 ? "↑" : "↓"} {formatCents(Math.abs(diff), { whole: true })}
            </span>
            <span className="block mt-1">since {shortDate(base.date)}</span>
          </span>
        )}
      </div>
      <div className="mt-3 -mx-1 flex-1 flex items-end">
        {history.length > 1 ? (
          <Sparkline points={history} />
        ) : (
          <p className="text-xs text-muted">The chart fills in as balances are saved each day.</p>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-2 sm:gap-3 mt-3 text-sm">
        <div className="rounded-2xl bg-bg px-3 py-2 min-w-0">
          <dt className="text-xs text-muted">Cash</dt>
          <dd className="num font-medium text-ink truncate">{formatCents(cashCents, { whole: true })}</dd>
        </div>
        <Link href="/investments" className="rounded-2xl bg-bg px-3 py-2 min-w-0 hover:bg-surface-2 transition-colors">
          <dt className="text-xs text-muted whitespace-nowrap">Investments<span className="hidden sm:inline"> →</span></dt>
          <dd className="num font-medium text-ink truncate">{formatCents(investmentsCents, { whole: true })}</dd>
        </Link>
        <div className="rounded-2xl bg-bg px-3 py-2 min-w-0">
          <dt className="text-xs text-muted">You owe</dt>
          <dd className="num font-medium text-ink truncate">{formatCents(liabilitiesCents, { whole: true })}</dd>
        </div>
      </dl>
      <p className="text-[11px] text-muted mt-2">Cash plus investments, minus credit cards and loans, from your connected accounts. Hidden accounts are left out.</p>
    </section>
  );
}
