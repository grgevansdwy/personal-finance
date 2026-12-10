import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getCategories, getItems, getSettings, txnsInRange, countToReview } from "@/lib/queries";
import { summarize, spendingByCategory, topMerchants, monthlyTrend } from "@/lib/reports";
import { addMonths, isMonth, monthLabel, monthRange, monthsBetween, todayInTz, monthOf, shortDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { getSubscriptions } from "@/lib/subscriptions";
import { MonthPicker } from "@/components/MonthPicker";
import { TrendChart } from "@/components/TrendChart";
import { MerchantIcon } from "@/components/MerchantIcon";
import { MoveToSubscriptions } from "@/components/MoveToSubscriptions";

export const metadata = { title: "Dashboard · Finance" };

function Delta({ cur, prev, goodWhenUp }: { cur: number; prev: number; goodWhenUp: boolean }) {
  if (prev === 0 && cur === 0) return <span className="text-xs text-muted">—</span>;
  const diff = cur - prev;
  if (diff === 0) return <span className="text-xs text-muted">same as last month</span>;
  const good = goodWhenUp ? diff > 0 : diff < 0;
  return (
    <span className={`text-xs ${good ? "text-pos" : "text-neg"}`}>
      {diff > 0 ? "▲" : "▼"} {formatCents(Math.abs(diff), { whole: true })} vs last month
    </span>
  );
}

export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const { supabase } = await requireUser();
  const sp = await searchParams;
  const settings = await getSettings(supabase);
  const today = todayInTz(settings.timezone);
  const minMonth = monthOf(settings.start_date);
  const maxMonth = monthOf(today);
  let month = typeof sp.month === "string" && isMonth(sp.month) ? sp.month : maxMonth;
  if (month < minMonth) month = minMonth;
  if (month > maxMonth) month = maxMonth;

  const prevMonth = addMonths(month, -1);
  const hasPrev = prevMonth >= minMonth; // months before the start date are hidden, so don't compare to them
  const trendFrom = addMonths(maxMonth, -11) < minMonth ? minMonth : addMonths(maxMonth, -11);
  const { from: rangeFrom } = monthRange(trendFrom < prevMonth ? trendFrom : prevMonth);
  const { to: rangeTo } = monthRange(maxMonth);

  const [all, categories, items, toReview, openSplits] = await Promise.all([
    txnsInRange(supabase, rangeFrom, rangeTo),
    getCategories(supabase),
    getItems(supabase),
    countToReview(supabase),
    supabase.from("splits").select("amount_cents").eq("status", "open"),
  ]);
  const subsCatId = categories.find((c) => c.plaid_key === "SUBSCRIPTIONS")?.id;
  const { subscriptions: subs, suggestions } = await getSubscriptions(supabase, today, subsCatId);
  const subsMonthly = subs.reduce((a, x) => a + x.monthlyCents, 0);
  const suggestable = subsCatId ? suggestions.filter((x) => x.matchValue.length >= 2) : [];

  const cur = all.filter((t) => monthOf(t.txn_date) === month);
  const prev = hasPrev ? all.filter((t) => monthOf(t.txn_date) === prevMonth) : [];
  const s = summarize(cur);
  const p = summarize(prev);
  const byCat = spendingByCategory(cur, prev);
  const merchants = topMerchants(cur, 8);
  const trend = monthlyTrend(all, monthsBetween(trendFrom, maxMonth));
  const catById = new Map(categories.map((c) => [c.id, c]));
  const maxCat = Math.max(...byCat.map((c) => Math.max(c.totalCents, c.prevCents)), 1);
  const owedCents = (openSplits.data ?? []).reduce((a, r) => a + (r.amount_cents as number), 0);
  const owedCount = openSplits.data?.length ?? 0;
  const activeItems = items.filter((i) => i.status !== "disconnected");

  if (activeItems.length === 0) {
    return (
      <div className="max-w-xl">
        <h1 className="text-2xl mb-2">Welcome</h1>
        <p className="text-muted mb-6">Link your first bank to start seeing income and spending.</p>
        <Link href="/settings" className="btn btn-primary">Link a bank</Link>
      </div>
    );
  }

  const cards = [
    { label: "Income", value: s.incomeCents, prev: p.incomeCents, goodUp: true },
    { label: "Spending", value: s.spendingCents, prev: p.spendingCents, goodUp: false },
    { label: "Net", value: s.netCents, prev: p.netCents, goodUp: true, sign: true },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl">Dashboard</h1>
        <MonthPicker month={month} min={minMonth} max={maxMonth} />
      </header>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="card p-4">
            <p className="label">{c.label}</p>
            <p className="num text-2xl mt-1 text-ink">{formatCents(c.value, { sign: c.sign })}</p>
            {hasPrev ? <Delta cur={c.value} prev={c.prev} goodWhenUp={c.goodUp} /> : <span className="text-xs text-muted">first month</span>}
          </div>
        ))}
        <div className="card p-4">
          <p className="label">Savings rate</p>
          <p className="num text-2xl mt-1 text-ink">{s.savingsRate === null ? "—" : `${Math.round(s.savingsRate * 100)}%`}</p>
          <span className="text-xs text-muted">
            {!hasPrev || p.savingsRate === null ? "net ÷ income" : `${Math.round(p.savingsRate * 100)}% last month`}
          </span>
        </div>
      </section>
      {s.pendingCents > 0 && (
        <p className="text-xs text-muted -mt-3">Includes {formatCents(s.pendingCents)} in pending transactions.</p>
      )}

      <section className="grid sm:grid-cols-2 gap-3">
        <Link href="/transactions?tab=review" className="card p-4 flex items-center justify-between transition-transform hover:-translate-y-0.5">
          <div>
            <p className="label">To review</p>
            <p className="text-sm mt-1">{toReview === 0 ? "All caught up" : `${toReview} transaction${toReview === 1 ? "" : "s"} waiting`}</p>
          </div>
          <span className="num text-2xl text-heading">{toReview}</span>
        </Link>
        <Link href="/owed" className="card p-4 flex items-center justify-between transition-transform hover:-translate-y-0.5">
          <div>
            <p className="label">Owed to me · not requested yet</p>
            <p className="text-sm mt-1">{owedCount === 0 ? "Nothing to request" : `${owedCount} split${owedCount === 1 ? "" : "s"}`}</p>
          </div>
          <span className="num text-2xl text-heading">{formatCents(owedCents, { whole: owedCents >= 100_000 })}</span>
        </Link>
      </section>

      <section className="grid lg:grid-cols-[3fr_2fr] gap-3">
        <div className="card p-4">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-base">Spending by category</h2>
            {hasPrev && <span className="text-xs text-muted">grey line = {monthLabel(prevMonth, "short")}</span>}
          </div>
          {byCat.length === 0 ? (
            <p className="text-sm text-muted">No spending this month yet.</p>
          ) : (
            <ul className="space-y-1">
              {byCat.map((c) => {
                const cat = c.categoryId ? catById.get(c.categoryId) : undefined;
                const href = `/transactions?tab=all&month=${month}&category=${c.categoryId ?? "none"}&counted=counted`;
                return (
                  <li key={c.categoryId ?? "none"}>
                    <Link href={href} className="group grid grid-cols-[9rem_1fr_6.5rem] items-center gap-3 rounded-sm px-2 py-1.5 hover:bg-surface-2" title={`${cat?.name ?? "Uncategorized"}: ${formatCents(c.totalCents)} (${c.count} transactions) · last month ${formatCents(c.prevCents)}`}>
                      <span className="text-sm truncate">{cat?.name ?? "Uncategorized"}</span>
                      <span className="relative h-3">
                        <span className="absolute inset-y-0 left-0 rounded-r-[4px]" style={{ width: `${(Math.max(c.totalCents, 0) / maxCat) * 100}%`, background: "var(--p-accent)" }} />
                        {c.prevCents > 0 && (
                          <span className="absolute -inset-y-0.5 w-0.5 bg-muted" style={{ left: `${(c.prevCents / maxCat) * 100}%` }} />
                        )}
                      </span>
                      <span className="num text-sm text-right">{formatCents(c.totalCents)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card p-4">
          <h2 className="text-base mb-3">Top merchants</h2>
          {merchants.length === 0 ? (
            <p className="text-sm text-muted">No spending this month yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {merchants.map((m) => (
                <li key={m.name}>
                  <Link href={`/transactions?tab=all&month=${month}&q=${encodeURIComponent(m.name)}`} className="flex items-center gap-3 py-2 px-1 rounded-sm hover:bg-surface-2">
                    <MerchantIcon name={m.name} logoUrl={m.logoUrl} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm truncate">{m.name}</span>
                      <span className="block text-xs text-muted">{m.count} transaction{m.count === 1 ? "" : "s"}</span>
                    </span>
                    <span className="num text-sm">{formatCents(m.totalCents)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="card p-4">
        <div className="flex items-baseline justify-between mb-3">
          <h2 className="text-base">Subscriptions</h2>
          {subs.length > 0 && (
            <span className="flex flex-wrap items-center justify-end gap-3 text-sm text-muted">
              <span>about <span className="num text-ink">{formatCents(subsMonthly)}</span>/month · <span className="num">{formatCents(subsMonthly * 12, { whole: true })}</span>/year</span>
            </span>
          )}
        </div>
        {subs.length === 0 ? (
          <p className="text-sm text-muted">Nothing in the Subscriptions category in the last couple of months.</p>
        ) : (
          <ul className="grid sm:grid-cols-2 gap-x-6 divide-y divide-line sm:divide-y-0">
            {subs.map((x) => (
              <li key={x.key} className="sm:border-b sm:border-line">
                <Link href={`/transactions?tab=all&q=${encodeURIComponent(x.name)}`} className="flex items-center gap-3 py-2 px-1 rounded-sm hover:bg-surface-2">
                  <MerchantIcon name={x.name} logoUrl={x.logoUrl} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm truncate">{x.name}</span>
                    <span className="block text-xs text-muted">
                      {x.cadenceGuessed ? "Monthly?" : x.cadence[0].toUpperCase() + x.cadence.slice(1)} · next ~{shortDate(x.nextDate)}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="num text-sm block">{formatCents(x.amountCents)}</span>
                    {x.cadence !== "monthly" && <span className="num text-xs text-muted block">{formatCents(x.monthlyCents)}/mo</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {suggestable.length > 0 && (
          <div className="mt-4 pt-3 border-t border-line">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <p className="text-xs text-muted">Repeats like a subscription but isn&apos;t in the Subscriptions category:</p>
              <MoveToSubscriptions matchValues={suggestable.map((x) => x.matchValue)} count={suggestable.length} />
            </div>
            <ul className="text-sm">
              {suggestable.map((x) => (
                <li key={x.key} className="flex items-center gap-2 py-1 text-muted">
                  <span className="flex-1 min-w-0 truncate">
                    <Link className="link-underline text-ink" href={`/transactions?tab=all&q=${encodeURIComponent(x.name)}`}>{x.name}</Link>
                    {" "}· {x.cadence} · in {catById.get(x.categoryId ?? "")?.name ?? "Uncategorized"}
                  </span>
                  <span className="num">{formatCents(x.amountCents)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="card p-4">
        <h2 className="text-base mb-3">Income vs spending</h2>
        <div className="grid lg:grid-cols-[1fr_auto] gap-6">
          <TrendChart data={trend} />
          <table className="text-sm self-start">
            <thead>
              <tr className="label text-left">
                <th className="font-semibold pr-4 pb-1">Month</th>
                <th className="font-semibold pr-4 pb-1 text-right">Income</th>
                <th className="font-semibold pr-4 pb-1 text-right">Spending</th>
                <th className="font-semibold pb-1 text-right">Net</th>
              </tr>
            </thead>
            <tbody>
              {[...trend].reverse().map((t) => (
                <tr key={t.month} className={t.month === month ? "font-semibold" : ""}>
                  <td className="pr-4 py-0.5"><Link className="link-underline" href={`/?month=${t.month}`}>{monthLabel(t.month, "short")}</Link></td>
                  <td className="num pr-4 text-right">{formatCents(t.incomeCents, { whole: true })}</td>
                  <td className="num pr-4 text-right">{formatCents(t.spendingCents, { whole: true })}</td>
                  <td className="num text-right">{formatCents(t.netCents, { whole: true, sign: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
