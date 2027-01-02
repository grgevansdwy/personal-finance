"use client";

import { useMemo, useState } from "react";
import { formatCents } from "@/lib/money";
import {
  buildPortfolio,
  type AccountGroup,
  type AccountSummary,
  type HoldingRow,
  type InvAccount,
  type Position,
  type SecurityRow,
} from "@/lib/investments";

// Ink, brand orange, then quieter tones, so the biggest slices read first.
const PALETTE = ["var(--p-ink)", "var(--p-brand)", "#8f8f88", "#f3a589", "#c8c8c2", "#5c5c57", "#f8cfbf", "#a8a8a2"];

const pct = (x: number | null, digits = 1) => (x == null ? "—" : `${(x * 100).toFixed(digits)}%`);
const qty = (n: number) => (Math.abs(n) >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : n.toLocaleString("en-US", { maximumFractionDigits: 4 }));
const price = (n: number | null) => (n == null ? "—" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })}`);

function GainChip({ cents, pctValue, size = "sm" }: { cents: number | null; pctValue?: number | null; size?: "sm" | "md" }) {
  if (cents == null) return <span className="text-xs text-muted">—</span>;
  if (cents === 0) return <span className="badge whitespace-nowrap">$0.00</span>;
  const up = cents > 0;
  return (
    <span className={`badge ${up ? "chip-up" : "chip-down"} ${size === "md" ? "text-sm" : ""} whitespace-nowrap`}>
      {up ? "↑" : "↓"} {formatCents(Math.abs(cents), { whole: Math.abs(cents) >= 100_000 })}
      {pctValue != null ? ` · ${pct(Math.abs(pctValue))}` : ""}
    </span>
  );
}

function StackedBar({ parts }: { parts: { label: string; value: number; share: number }[] }) {
  return (
    <div>
      <div className="flex h-3 rounded-full overflow-hidden bg-surface-2" role="img" aria-label={parts.map((p) => `${p.label} ${pct(p.share, 0)}`).join(", ")}>
        {parts.map((p, i) => (
          <div key={p.label} style={{ width: `${Math.max(p.share * 100, 0)}%`, background: PALETTE[i % PALETTE.length] }} title={`${p.label}: ${pct(p.share)}`} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        {parts.map((p, i) => (
          <li key={p.label} className="flex items-center gap-2 min-w-0">
            <span className="size-2.5 rounded-full shrink-0" style={{ background: PALETTE[i % PALETTE.length] }} aria-hidden />
            <span className="truncate text-muted">{p.label}</span>
            <span className="num text-ink ml-auto">{pct(p.share, 0)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Avatar({ p }: { p: Position }) {
  const text = p.assetType === "Cash" ? "$" : (p.ticker || p.name).replace(/[^A-Za-z0-9]/g, "").slice(0, p.ticker ? 4 : 2).toUpperCase();
  return (
    <span className={`size-10 shrink-0 rounded-full flex items-center justify-center text-[10px] font-semibold tracking-tight ${p.assetType === "Cash" ? "bg-pos-soft text-pos" : "bg-surface-2 text-ink"}`} aria-hidden>
      {text}
    </span>
  );
}

type Filter = { kind: "all" } | { kind: "group"; group: AccountGroup } | { kind: "account"; id: string };
type SortKey = "value" | "gain" | "gainPct" | "name";

function AccountTile({ a, active, onClick }: { a: AccountSummary; active: boolean; onClick: () => void }) {
  const gainPct = a.gainCents != null && a.costCents ? a.gainCents / a.costCents : null;
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`card p-4 text-left transition-all hover:-translate-y-0.5 ${active ? "ring-2 ring-ink" : ""}`}
    >
      {/* Phone: one compact row */}
      <div className="sm:hidden flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-ink truncate">{a.name}{a.mask ? <span className="text-muted font-normal"> ••{a.mask}</span> : null}</p>
          <p className="text-xs text-muted truncate">{a.kind.label} · {a.institution_name}{a.estimated ? " · Estimated" : ""}</p>
        </div>
        <div className="text-right shrink-0 flex flex-col items-end gap-1">
          <span className="num font-semibold text-ink">{formatCents(a.valueCents, { whole: true })}</span>
          <GainChip cents={a.gainCents} pctValue={gainPct} />
        </div>
      </div>
      {/* Tablet and up */}
      <div className="hidden sm:block">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-muted truncate">{a.institution_name}</p>
          <p className="font-medium text-ink truncate">{a.name}{a.mask ? <span className="text-muted font-normal"> ••{a.mask}</span> : null}</p>
        </div>
        <span className="badge shrink-0">{a.kind.label}</span>
      </div>
      <p className="num text-2xl font-semibold text-ink mt-3">{formatCents(a.valueCents, { whole: true })}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <GainChip cents={a.gainCents} pctValue={gainPct} />
        {a.kind.tax && <span>{a.kind.tax}</span>}
        <span>· {a.hasHoldings ? `${a.holdingsCount} holding${a.holdingsCount === 1 ? "" : "s"}` : a.estimated ? "Estimated" : "Total only"}</span>
      </div>
      </div>
    </button>
  );
}

export function InvestmentsView({ accounts, holdings, securities }: { accounts: InvAccount[]; holdings: HoldingRow[]; securities: SecurityRow[] }) {
  const all = useMemo(() => buildPortfolio(accounts, holdings, securities), [accounts, holdings, securities]);
  const [filter, setFilter] = useState<Filter>({ kind: "all" });
  const [sort, setSort] = useState<SortKey>("value");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const scoped = useMemo(() => {
    if (filter.kind === "all") return all;
    const ids = new Set(
      all.accounts.filter((a) => (filter.kind === "group" ? a.kind.group === filter.group : a.id === filter.id)).map((a) => a.id),
    );
    return buildPortfolio(accounts.filter((a) => ids.has(a.id)), holdings, securities);
  }, [all, filter, accounts, holdings, securities]);

  const acctName = useMemo(() => new Map(all.accounts.map((a) => [a.id, `${a.institution_name} · ${a.kind.label}${a.mask ? ` ••${a.mask}` : ""}`])), [all]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = scoped.positions.filter((p) => !needle || p.ticker.toLowerCase().includes(needle) || p.name.toLowerCase().includes(needle));
    const by: Record<SortKey, (a: Position, b: Position) => number> = {
      value: (a, b) => b.valueCents - a.valueCents,
      gain: (a, b) => (b.gainCents ?? -Infinity) - (a.gainCents ?? -Infinity),
      gainPct: (a, b) => (b.gainPct ?? -Infinity) - (a.gainPct ?? -Infinity),
      name: (a, b) => (a.ticker || a.name).localeCompare(b.ticker || b.name),
    };
    return [...list].sort(by[sort]);
  }, [scoped, q, sort]);

  const scopeLabel =
    filter.kind === "all" ? "All accounts" : filter.kind === "group" ? filter.group : acctName.get(filter.id) ?? "Account";

  return (
    <div className="space-y-5">
      {/* Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-3xl p-5 bg-brand text-brand-ink">
          <p className="text-sm font-medium text-brand-ink/85">Total invested value</p>
          <p className="num text-[2rem] leading-tight font-semibold mt-3">{formatCents(scoped.totalCents)}</p>
          <p className="text-xs text-brand-ink/80 mt-3">{scopeLabel} · {scoped.accounts.length} account{scoped.accounts.length === 1 ? "" : "s"}</p>
          {scoped.gainCents != null && (
            <p className="sm:hidden mt-3 pt-3 border-t border-white/25 text-sm flex items-center justify-between gap-2">
              <span className="text-brand-ink/85">Gain / loss</span>
              <span className="num font-semibold">{formatCents(scoped.gainCents, { sign: true })} · {pct(scoped.gainPct)}</span>
            </p>
          )}
        </div>
        <div className="card p-5 hidden sm:block">
          <p className="label">Gain / loss</p>
          <p className={`num text-[2rem] leading-tight font-semibold mt-3 ${scoped.gainCents == null ? "text-ink" : scoped.gainCents >= 0 ? "text-pos" : "text-neg"}`}>
            {scoped.gainCents == null ? "—" : formatCents(scoped.gainCents, { sign: true })}
          </p>
          <p className="text-xs text-muted mt-3">
            {scoped.gainCents == null
              ? "Your broker hasn't shared what you paid yet."
              : `${pct(scoped.gainPct)} on what you paid${scoped.gainCoverage < 0.98 ? ` · covers ${pct(scoped.gainCoverage, 0)} of holdings` : ""}`}
          </p>
        </div>
        <div className="card p-5 sm:hidden space-y-5">
          {scoped.groups.length > 0 && (
            <div>
              <p className="label mb-3">By account type</p>
              <StackedBar parts={scoped.groups.map((g) => ({ label: g.group, value: g.valueCents, share: g.share }))} />
            </div>
          )}
          {scoped.assets.length > 0 && (
            <div>
              <p className="label mb-3">By asset</p>
              <StackedBar parts={scoped.assets.map((a) => ({ label: a.type, value: a.valueCents, share: a.share }))} />
            </div>
          )}
        </div>
        <div className="card p-5 hidden sm:block">
          <p className="label mb-3">By account type</p>
          {scoped.groups.length ? <StackedBar parts={scoped.groups.map((g) => ({ label: g.group, value: g.valueCents, share: g.share }))} /> : <p className="text-xs text-muted">—</p>}
        </div>
        <div className="card p-5 hidden sm:block">
          <p className="label mb-3">By asset</p>
          {scoped.assets.length ? <StackedBar parts={scoped.assets.map((a) => ({ label: a.type, value: a.valueCents, share: a.share }))} /> : <p className="text-xs text-muted">No holdings shared yet</p>}
        </div>
      </section>

      {/* Accounts by group */}
      <section className="space-y-4">
        <div className="flex gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap [&>button]:shrink-0 [&>button]:whitespace-nowrap" role="tablist" aria-label="Filter by account type">
          <button className={`btn btn-sm ${filter.kind === "all" ? "btn-primary" : ""}`} onClick={() => setFilter({ kind: "all" })}>All · {formatCents(all.totalCents, { whole: true })}</button>
          {all.groups.map((g) => (
            <button key={g.group} className={`btn btn-sm ${filter.kind === "group" && filter.group === g.group ? "btn-primary" : ""}`} onClick={() => setFilter({ kind: "group", group: g.group })}>
              {g.group} · {formatCents(g.valueCents, { whole: true })}
            </button>
          ))}
        </div>
        {all.groups.map((g) => (
          <div key={g.group}>
            <div className="flex items-baseline justify-between mb-2">
              <h2 className="text-base">{g.group}</h2>
              <span className="text-xs text-muted num">{formatCents(g.valueCents, { whole: true })} · {pct(g.share, 0)}</span>
            </div>
            <div className="grid gap-2 sm:gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {g.accounts.map((a) => (
                <AccountTile
                  key={a.id}
                  a={a}
                  active={filter.kind === "account" && filter.id === a.id}
                  onClick={() => setFilter(filter.kind === "account" && filter.id === a.id ? { kind: "all" } : { kind: "account", id: a.id })}
                />
              ))}
            </div>
          </div>
        ))}
      </section>

      {/* Holdings */}
      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base">Holdings</h2>
            <p className="text-xs text-muted">{scopeLabel} · {rows.length} position{rows.length === 1 ? "" : "s"}{filter.kind !== "all" && <> · <button className="link-underline text-ink" onClick={() => setFilter({ kind: "all" })}>show all</button></>}</p>
          </div>
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <input className="input text-sm flex-1 sm:w-48" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search holdings" />
            <select className="input text-sm w-auto" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort holdings">
              <option value="value">Biggest first</option>
              <option value="gain">Gain ($)</option>
              <option value="gainPct">Gain (%)</option>
              <option value="name">A–Z</option>
            </select>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="text-sm text-muted py-6 text-center">
            {scoped.positions.length ? "No holdings match your search." : "This account only shares its total value, not individual holdings."}
          </p>
        ) : (
          <>
            {/* Header (tablet and up) */}
            <div className="hidden md:grid grid-cols-[minmax(0,2.2fr)_1fr_1fr_1.2fr_1.2fr_1fr] gap-3 px-3 pb-2 text-xs text-muted border-b border-line">
              <span>Holding</span><span className="text-right">Shares</span><span className="text-right">Price</span>
              <span className="text-right">Value</span><span className="text-right">Gain</span><span className="text-right">Weight</span>
            </div>
            <ul className="divide-y divide-line">
              {rows.map((p) => {
                const isOpen = open === p.key;
                return (
                  <li key={p.key}>
                    <button className="w-full text-left px-1 md:px-3 py-3 hover:bg-surface-2 rounded-2xl transition-colors" onClick={() => setOpen(isOpen ? null : p.key)} aria-expanded={isOpen}>
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,2.2fr)_1fr_1fr_1.2fr_1.2fr_1fr] gap-3 items-center">
                        <span className="flex items-center gap-3 min-w-0">
                          <Avatar p={p} />
                          <span className="min-w-0">
                            <span className="block font-medium text-ink truncate">{p.ticker || p.name}</span>
                            <span className="block text-xs text-muted truncate">{p.ticker ? p.name : ""}{p.ticker ? " · " : ""}{p.assetType}</span>
                          </span>
                        </span>
                        {/* Phone: value + gain on the right */}
                        <span className="md:hidden text-right">
                          <span className="block num font-medium text-ink">{formatCents(p.valueCents)}</span>
                          <span className="block mt-0.5"><GainChip cents={p.gainCents} pctValue={p.gainPct} /></span>
                        </span>
                        <span className="hidden md:block num text-right text-sm">{p.assetType === "Cash" ? "—" : qty(p.quantity)}</span>
                        <span className="hidden md:block num text-right text-sm">{p.assetType === "Cash" ? "—" : price(p.price)}</span>
                        <span className="hidden md:block num text-right font-medium text-ink">{formatCents(p.valueCents)}</span>
                        <span className="hidden md:flex justify-end"><GainChip cents={p.gainCents} pctValue={p.gainPct} /></span>
                        <span className="hidden md:flex items-center justify-end gap-2">
                          <span className="w-12 h-1.5 rounded-full bg-surface-2 overflow-hidden"><span className="block h-full bg-ink rounded-full" style={{ width: `${Math.min(p.share * 100, 100)}%` }} /></span>
                          <span className="num text-xs w-10 text-right">{pct(p.share, p.share < 0.1 ? 1 : 0)}</span>
                        </span>
                      </div>
                    </button>
                    {isOpen && (
                      <div className="px-3 pb-3 -mt-1 text-xs text-muted space-y-1">
                        <p className="md:hidden">
                          {p.assetType !== "Cash" && <>{qty(p.quantity)} shares at {price(p.price)} · </>}{pct(p.share)} of holdings
                          {p.costCents != null && p.costComplete && <> · paid {formatCents(p.costCents)}</>}
                        </p>
                        <p className="hidden md:block">{p.costCents != null && p.costComplete ? <>You paid {formatCents(p.costCents)} in total.</> : p.assetType === "Cash" ? "Uninvested cash." : "Cost basis not shared by the broker."}{p.sector ? ` · ${p.sector}` : ""}</p>
                        <ul className="space-y-0.5">
                          {[...p.accounts].sort((a, b) => b.valueCents - a.valueCents).map((x) => (
                            <li key={x.accountId} className="flex justify-between gap-3">
                              <span className="truncate">{acctName.get(x.accountId) ?? "Account"}</span>
                              <span className="num text-ink shrink-0">{p.assetType === "Cash" ? "" : `${qty(x.quantity)} · `}{formatCents(x.valueCents)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
