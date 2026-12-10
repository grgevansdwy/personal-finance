"use client";

import { useMemo, useState } from "react";
import { useBusy } from "@/components/useBusy";
import clsx from "clsx";
import type { Category, Person, Split, Txn } from "@/lib/types";
import { isCounted } from "@/lib/types";
import { formatCents } from "@/lib/money";
import { shortDate } from "@/lib/dates";
import { updateTransactions, markAllReviewed } from "@/app/actions";
import { MerchantIcon } from "@/components/MerchantIcon";
import { TransactionPanel } from "@/components/TransactionPanel";
import { useToast } from "@/components/useToast";

export function CountedPill({ kind, onClick, disabled, busy }: { kind: Txn["kind"]; onClick?: () => void; disabled?: boolean; busy?: boolean }) {
  const counted = isCounted(kind);
  const label = counted ? "Counted" : "Not counted";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      title={counted ? "Counts toward income/spending. Click to stop counting it." : "Not in income/spending. Click to count it."}
      className={clsx(
        "badge cursor-pointer transition-colors hover:ring-1 hover:ring-accent",
        counted ? "badge-accent" : "",
      )}
    >
      {counted ? "✓ " : ""}{label}
    </button>
  );
}

export function TransactionsTable({
  rows,
  splits,
  categories,
  people,
  tab,
}: {
  rows: Txn[];
  splits: Split[];
  categories: Category[];
  people: Person[];
  tab: "review" | "reviewed" | "all";
}) {
  const reviewTab = tab === "review";
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const { pending, isBusy, begin } = useBusy();
  const { toast, Toast } = useToast();
  const splitsByTxn = useMemo(() => {
    const m = new Map<string, Split[]>();
    for (const s of splits) if (s.transaction_id) m.set(s.transaction_id, [...(m.get(s.transaction_id) ?? []), s]);
    return m;
  }, [splits]);

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  function run(key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, after?: () => void) {
    begin(key, async () => {
      const r = await fn();
      if (!r.ok) toast(r.error ?? "Something went wrong", "error");
      else {
        if (r.message) toast(r.message);
        after?.();
      }
    });
  }

  const ids = [...selected];
  const openTxn = rows.find((r) => r.id === openId) ?? null;

  return (
    <div className="space-y-2">
      {selected.size > 0 ? (
        <div className="card px-3 py-2 flex flex-wrap items-center gap-2 sticky top-2 z-10 shadow-sm">
          <span className="text-sm font-semibold mr-1">{selected.size} selected</span>
          <select
            className="input h-8 text-sm"
            defaultValue=""
            disabled={pending}
            onChange={(e) => {
              const v = e.target.value;
              e.target.value = "";
              if (v) run("bulk-cat", () => updateTransactions({ ids, categoryId: v }));
            }}
          >
            <option value="" disabled>Set category…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="btn btn-sm" disabled={pending} aria-busy={isBusy("bulk-on")} onClick={() => run("bulk-on", () => updateTransactions({ ids, counted: true }))}>Counted</button>
          <button className="btn btn-sm" disabled={pending} aria-busy={isBusy("bulk-off")} onClick={() => run("bulk-off", () => updateTransactions({ ids, counted: false }))}>Not counted</button>
          {tab !== "reviewed" && (
            <button className="btn btn-sm btn-primary" disabled={pending} aria-busy={isBusy("bulk-done")} onClick={() => run("bulk-done", () => updateTransactions({ ids, reviewed: true }), () => setSelected(new Set()))}>Mark done</button>
          )}
          {!reviewTab && (
            <button className="btn btn-sm btn-ghost" disabled={pending} aria-busy={isBusy("bulk-undo")} onClick={() => run("bulk-undo", () => updateTransactions({ ids, reviewed: false }), () => setSelected(new Set()))}>Back to review</button>
          )}
          <button className="btn btn-sm btn-ghost ml-auto" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      ) : reviewTab && rows.length > 0 ? (
        <div className="flex justify-end">
          <button
            className="btn btn-sm"
            disabled={pending}
            aria-busy={isBusy("all-done")}
            onClick={() => {
              if (confirm("Mark every transaction in To review as done?")) run("all-done", () => markAllReviewed());
            }}
          >
            Mark all done
          </button>
        </div>
      ) : null}

      <div className="card overflow-x-auto p-2">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted text-[13px] [&>th]:bg-surface-2 [&>th:first-child]:rounded-l-2xl [&>th:last-child]:rounded-r-2xl">
              <th className="w-10 px-3 py-3">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                />
              </th>
              <th className="py-3 pr-3 font-medium w-20">Date</th>
              <th className="py-3 pr-3 font-medium">Merchant</th>
              <th className="py-3 pr-3 font-medium">Account</th>
              <th className="py-3 pr-3 font-medium">Category</th>
              <th className="py-3 pr-3 font-medium text-right">Amount</th>
              <th className="py-3 pr-3 font-medium">Counted</th>
              <th className="py-3 pr-3 font-medium w-32"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-10 text-center text-muted">
                  {reviewTab ? "Nothing to review. You're all caught up." : tab === "reviewed" ? "Nothing reviewed yet. Transactions move here when you mark them Done." : "No transactions match."}
                </td>
              </tr>
            )}
            {rows.map((t) => {
              const tSplits = splitsByTxn.get(t.id) ?? [];
              const counted = isCounted(t.kind);
              return (
                <tr
                  key={t.id}
                  className={clsx(
                    "border-b border-line last:border-0 transition-colors [&>td]:py-3",
                    selected.has(t.id) ? "bg-brand-soft/60" : "hover:bg-surface-2/60",
                    !counted && "text-muted",
                  )}
                >
                  <td className="px-3 py-2 align-middle">
                    <input type="checkbox" aria-label={`Select ${t.display_name}`} checked={selected.has(t.id)} onChange={() => toggle(t.id)} />
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap num text-xs">{shortDate(t.txn_date)}</td>
                  <td className="py-2 pr-3 max-w-[22rem]">
                    <button type="button" onClick={() => setOpenId(t.id)} className="flex items-center gap-2.5 text-left w-full group">
                      <MerchantIcon name={t.display_name} logoUrl={t.logo_url} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate font-medium text-ink group-hover:underline">{t.display_name}</span>
                          {t.pending && <span className="badge badge-warn">Pending</span>}
                          {t.notes && <span title={t.notes} aria-label="Has notes">✎</span>}
                        </span>
                        {(t.original_description ?? t.name) !== t.display_name && (
                          <span className="block text-xs text-muted truncate">{t.original_description ?? t.name}</span>
                        )}
                      </span>
                    </button>
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap text-xs">
                    <span className="block">{t.account_name}{t.account_mask ? ` ••${t.account_mask}` : ""}</span>
                    <span className="block text-muted">{t.institution_name}</span>
                  </td>
                  <td className="py-2 pr-3">
                    <span className="flex items-center gap-1.5">
                    <select
                      className="input h-8 text-sm max-w-44"
                      aria-label="Category"
                      value={t.category_id ?? ""}
                      disabled={isBusy(`cat:${t.id}`)}
                      onChange={(e) => run(`cat:${t.id}`, () => updateTransactions({ ids: [t.id], categoryId: e.target.value || null }))}
                    >
                      <option value="">—</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    {isBusy(`cat:${t.id}`) && <span className="spinner text-muted" aria-label="Saving" />}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap">
                    {t.split_cents > 0 ? (
                      <>
                        <span className="num" title="Your share after the split">{formatCents(t.my_amount_cents, { sign: true })}</span>
                        <span className="block text-xs text-muted">of {formatCents(Math.abs(t.amount_cents))} total</span>
                      </>
                    ) : (
                      <span className={clsx("num", t.amount_cents > 0 && counted && "text-pos")}>{formatCents(t.amount_cents, { sign: true })}</span>
                    )}
                    {(t.user_amount_cents !== null || t.user_date !== null) && (
                      <span className="block text-xs text-muted" title={`Bank said ${formatCents(t.bank_amount_cents, { sign: true })} on ${t.bank_txn_date}`}>edited</span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <CountedPill kind={t.kind} busy={isBusy(`cnt:${t.id}`)} onClick={() => run(`cnt:${t.id}`, () => updateTransactions({ ids: [t.id], counted: !counted }))} />
                  </td>
                  <td className="py-2 pr-3">
                    <div className="flex items-center gap-1 justify-end">
                      <button className="btn btn-sm" onClick={() => setOpenId(t.id)} title="Edit details or split">
                        Edit{tSplits.length ? ` · split ${tSplits.length}` : ""}
                      </button>
                      {t.pending ? (
                        <span className="text-xs text-muted px-2" title="The amount can still change. You can review it once it posts.">Waiting to post</span>
                      ) : t.reviewed_at === null ? (
                        <button className="btn btn-sm btn-primary" aria-busy={isBusy(`done:${t.id}`)} onClick={() => run(`done:${t.id}`, () => updateTransactions({ ids: [t.id], reviewed: true }))} title="Mark reviewed">
                          Done
                        </button>
                      ) : (
                        <button className="btn btn-sm btn-ghost" aria-busy={isBusy(`undo:${t.id}`)} onClick={() => run(`undo:${t.id}`, () => updateTransactions({ ids: [t.id], reviewed: false }))} title="Send back to To review">
                          ✓ Undo
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {openTxn && (
        <TransactionPanel
          key={openTxn.id}
          txn={openTxn}
          splits={splitsByTxn.get(openTxn.id) ?? []}
          categories={categories}
          people={people}
          onClose={() => setOpenId(null)}
        />
      )}
      <Toast />
    </div>
  );
}
