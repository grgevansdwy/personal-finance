import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getCategories, getItems, getSettings, txnsInRange, countToReview } from "@/lib/queries";
import { summarize, spendingByCategory, topMerchants, monthlyTrend } from "@/lib/reports";
import { addMonths, isMonth, monthLabel, monthRange, monthsBetween, todayInTz, monthOf, shortDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { getSubscriptions } from "@/lib/subscriptions";
import { getCards, getNetWorth } from "@/lib/networth";
import { NetWorthCard } from "@/components/NetWorthCard";
import { CreditCardsPanel } from "@/components/CreditCardsPanel";
import { MonthPicker } from "@/components/MonthPicker";
import { TrendChart } from "@/components/TrendChart";
import { MerchantIcon } from "@/components/MerchantIcon";
import { MoveToSubscriptions } from "@/components/MoveToSubscriptions";

export const metadata = { title: "Dashboard · Finance" };

function Delta({ cur, prev, goodWhenUp, onBrand }: { cur: number; prev: number; goodWhenUp: boolean; onBrand?: boolean }) {
  const muted = onBrand ? "text-brand-ink/80" : "text-muted";
  if (prev === 0 && cur === 0) return <span className={`text-xs ${muted}`}>No activity yet</span>;
  const diff = cur - prev;
  if (diff === 0 || prev === 0) return <span className={`text-xs ${muted}`}>{diff === 0 ? "Same as last month" : "vs nothing last month"}</span>;
  const pct = Math.round((Math.abs(diff) / Math.abs(prev)) * 100);
  const good = goodWhenUp ? diff > 0 : diff < 0;
  const chip = onBrand ? "bg-white/20 text-brand-ink" : good ? "chip-up" : "chip-down";
  return (
    <span className={`flex items-center gap-2 text-xs ${muted}`}>
      <span className={`badge ${chip}`}>{diff > 0 ? "↑" : "↓"} {pct}%</span>
      vs last month
    </span>
  );
}

const ICONS: Record<string, React.ReactNode> = {
  Income: <path d="M12 19V5m0 0-6 6m6-6 6 6" />,
  Spending: <path d="M12 5v14m0 0 6-6m-6 6-6-6" />,
  Net: <path d="M3 12h4l3 7 4-14 3 7h4" />,
  "Savings rate": <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
};
function Icon({ name }: { name: string }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(new Date()));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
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

  const [all, categories, items, toReview, openSplits, worth, creditCards] = await Promise.all([
    txnsInRange(supabase, rangeFrom, rangeTo),
    getCategories(supabase),
    getItems(supabase),
    countToReview(supabase),
    supabase.from("splits").select("amount_cents").eq("status", "open"),
    getNetWorth(supabase, today),
    getCards(supabase),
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
  const creditItemIds = new Set(worth.accounts.filter((a) => a.type === "credit").map((a) => a.item_id));
  const cardItems = activeItems.filter((i) => creditItemIds.has(i.id));
  const needsReconnect = cardItems.filter((i) => i.liabilities_status === "needs_consent").map((i) => i.institution_name);
  const notEnabled = cardItems.some((i) => i.liabilities_status === "not_enabled");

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
    { label: "Spending", value: s.spendingCents, prev: p.spendingCents, goodUp: false, brand: true },
    { label: "Income", value: s.incomeCents, prev: p.incomeCents, goodUp: true },
    { label: "Net", value: s.netCents, prev: p.netCents, goodUp: true, sign: true },
  ];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div>
          <h1 className="text-3xl sm:text-4xl">{greeting(settings.timezone)}</h1>
          <p className="text-muted mt-1.5">Here&apos;s where your money went in {monthLabel(month)}.</p>
        </div>
        <div className="rounded-full bg-surface border border-line p-1"><MonthPicker month={month} min={minMonth} max={maxMonth} /></div>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {cards.map((c) => (
          <div key={c.label} className={c.brand ? "rounded-3xl p-5 bg-brand text-brand-ink" : "card p-5"}>
            <div className="flex items-start justify-between">
              <p className={c.brand ? "text-sm font-medium text-brand-ink/85" : "label"}>{c.label}</p>
              <span className={c.brand ? "icon-circle border-white/30 text-brand-ink" : "icon-circle"}><Icon name={c.label} /></span>
            </div>
            <p className={`num text-[2rem] leading-tight font-semibold mt-3 ${c.brand ? "" : "text-ink"}`}>{formatCents(c.value, { sign: c.sign })}</p>
            <div className="mt-3">
              {hasPrev ? <Delta cur={c.value} prev={c.prev} goodWhenUp={c.goodUp} onBrand={c.brand} /> : <span className={`text-xs ${c.brand ? "text-brand-ink/80" : "text-muted"}`}>First month</span>}
            </div>
          </div>
        ))}
        <div className="card p-5">
          <div className="flex items-start justify-between">
            <p className="label">Savings rate</p>
            <span className="icon-circle"><Icon name="Savings rate" /></span>
          </div>
          <p className="num text-[2rem] leading-tight font-semibold mt-3 text-ink">{s.savingsRate === null ? "—" : `${Math.round(s.savingsRate * 100)}%`}</p>
          <div className="mt-3 h-2 rounded-full overflow-hidden" style={{ background: "repeating-linear-gradient(135deg, var(--p-line) 0 4px, transparent 4px 8px)" }}>
            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(Math.max(s.savingsRate ?? 0, 0), 1) * 100}%` }} />
          </div>
          <p className="text-xs text-muted mt-2">
            {!hasPrev || p.savingsRate === null ? "Net ÷ income" : `${Math.round(p.savingsRate * 100)}% last month`}
          </p>
        </div>
      </section>
      {s.pendingCents > 0 && (
        <p className="text-xs text-muted -mt-2">Includes {formatCents(s.pendingCents)} in pending transactions.</p>
      )}

      <section className={`grid gap-4 ${creditCards.length ? "lg:grid-cols-[2fr_3fr]" : ""}`}>
        <NetWorthCard netWorthCents={worth.netWorthCents} assetsCents={worth.assetsCents} liabilitiesCents={worth.liabilitiesCents} history={worth.history} />
        {creditCards.length > 0 && <CreditCardsPanel cards={creditCards} today={today} needsReconnect={needsReconnect} notEnabled={notEnabled} />}
      </section>

      <section className="grid sm:grid-cols-2 gap-4">
        <Link href="/transactions?tab=review" className="card p-5 flex items-center justify-between transition-transform hover:-translate-y-0.5">
          <div>
            <p className="label">To review</p>
            <p className="text-sm mt-1">{toReview === 0 ? "All caught up" : `${toReview} transaction${toReview === 1 ? "" : "s"} waiting`}</p>
          </div>
          <span className="flex items-center gap-3">
            <span className="num text-3xl font-semibold">{toReview}</span>
            <span className="size-10 rounded-full bg-accent text-accent-ink flex items-center justify-center" aria-hidden>→</span>
          </span>
        </Link>
        <Link href="/owed" className="card p-5 flex items-center justify-between transition-transform hover:-translate-y-0.5">
          <div>
            <p className="label">Owed to me · not requested yet</p>
            <p className="text-sm mt-1">{owedCount === 0 ? "Nothing to request" : `${owedCount} split${owedCount === 1 ? "" : "s"}`}</p>
          </div>
          <span className="flex items-center gap-3">
            <span className="num text-3xl font-semibold">{formatCents(owedCents, { whole: owedCents >= 100_000 })}</span>
            <span className="size-10 rounded-full bg-accent text-accent-ink flex items-center justify-center" aria-hidden>→</span>
          </span>
        </Link>
      </section>

      <section className="grid lg:grid-cols-[3fr_2fr] gap-4">
        <div className="card p-5">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-base">Spending by category</h2>
            {hasPrev && <span className="text-xs text-muted">black tick = {monthLabel(prevMonth, "short")}</span>}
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
                    <Link href={href} className="group grid grid-cols-[9rem_1fr_6.5rem] items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2" title={`${cat?.name ?? "Uncategorized"}: ${formatCents(c.totalCents)} (${c.count} transactions) · last month ${formatCents(c.prevCents)}`}>
                      <span className="text-sm truncate">{cat?.name ?? "Uncategorized"}</span>
                      <span className="relative h-3">
                        <span className="absolute inset-0 rounded-full" style={{ background: "repeating-linear-gradient(135deg, var(--p-line) 0 4px, transparent 4px 8px)" }} />
                        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(Math.max(c.totalCents, 0) / maxCat) * 100}%`, background: "var(--p-brand)" }} />
                        {c.prevCents > 0 && (
                          <span className="absolute -inset-y-1 w-0.5 rounded-full bg-ink" style={{ left: `${(c.prevCents / maxCat) * 100}%` }} />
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

        <div className="card p-5">
          <h2 className="text-base mb-3">Top merchants</h2>
          {merchants.length === 0 ? (
            <p className="text-sm text-muted">No spending this month yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {merchants.map((m) => (
                <li key={m.name}>
                  <Link href={`/transactions?tab=all&month=${month}&q=${encodeURIComponent(m.name)}`} className="flex items-center gap-3 py-2 px-1 rounded-xl hover:bg-surface-2">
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

      <section className="card p-5">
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
                <Link href={`/transactions?tab=all&q=${encodeURIComponent(x.name)}`} className="flex items-center gap-3 py-2 px-1 rounded-xl hover:bg-surface-2">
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

      <section className="card p-5">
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
