"use client";

import { CopyCode } from "@/components/CopyCode";
import { useBusy } from "@/components/useBusy";
import { formatCents } from "@/lib/money";
import { shortDate } from "@/lib/dates";
import { markSplitsRequested, deleteSplit } from "@/app/actions";
import { useToast } from "@/components/useToast";

export type OwedRow = {
  id: string;
  person_id: string;
  person_name: string;
  person_code: string;
  request_code: string | null;
  amount_cents: number;
  requested_at: string | null;
  txn: { display_name: string; txn_date: string; amount_cents: number } | null;
};

export function OwedList({ open, requested }: { open: OwedRow[]; requested: OwedRow[] }) {
  const { pending, isBusy, begin } = useBusy();
  const { toast, Toast } = useToast();
  const run = (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) =>
    begin(key, async () => {
      const r = await fn();
      toast(r.ok ? msg : r.error ?? "Error", r.ok ? "info" : "error");
    });

  const byPerson = new Map<string, OwedRow[]>();
  for (const r of open) byPerson.set(r.person_id, [...(byPerson.get(r.person_id) ?? []), r]);
  const groups = [...byPerson.values()].sort((a, b) => b.reduce((x, r) => x + r.amount_cents, 0) - a.reduce((x, r) => x + r.amount_cents, 0));

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-base">To request</h2>
        {groups.length === 0 && <p className="card p-6 text-sm text-muted text-center">Nothing to request. Use <b>Edit → Split</b> on a transaction to add one.</p>}
        {groups.map((rows) => {
          const total = rows.reduce((a, r) => a + r.amount_cents, 0);
          return (
            <div key={rows[0].person_id} className="card">
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line">
                <div>
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {rows[0].person_name}
                    <CopyCode code={rows[0].person_code} label={`request code for ${rows[0].person_name}`} />
                  </p>
                  <p className="text-xs text-muted mt-1">{rows.length} item{rows.length === 1 ? "" : "s"}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="num text-lg">{formatCents(total)}</span>
                  <button className="btn btn-primary btn-sm" disabled={pending} aria-busy={isBusy(`all:${rows[0].person_id}`)} onClick={() => run(`all:${rows[0].person_id}`, () => markSplitsRequested(rows.map((r) => r.id)), `Marked ${rows[0].person_name} as requested`)}>
                    Requested all
                  </button>
                </div>
              </div>
              <ul className="divide-y divide-line">
                {rows.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                    <span className="flex-1 min-w-0">
                      <span className="block truncate">{r.txn?.display_name ?? "Transaction no longer available"}</span>
                      {r.txn && <span className="block text-xs text-muted">{shortDate(r.txn.txn_date)} · total {formatCents(Math.abs(r.txn.amount_cents))}</span>}
                    </span>
                    <span className="num">{formatCents(r.amount_cents)}</span>
                    <button className="btn btn-sm" disabled={pending} aria-busy={isBusy(`req:${r.id}`)} onClick={() => run(`req:${r.id}`, () => markSplitsRequested([r.id]), "Marked requested")}>Requested</button>
                    <button className="btn btn-sm btn-ghost" disabled={pending} aria-busy={isBusy(`del:${r.id}`)} aria-label="Delete split" title="Delete split (counts the full amount as yours again)" onClick={() => confirm("Delete this split?") && run(`del:${r.id}`, () => deleteSplit(r.id), "Split deleted")}>✕</button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      {requested.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base">Recently requested</h2>
          <ul className="card divide-y divide-line">
            {requested.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2 text-sm text-muted">
                <span className="w-28 shrink-0 text-ink">{r.person_name}</span>
                <span className="flex-1 min-w-0">
                  <span className="block truncate">{r.txn?.display_name ?? "—"}</span>
                  {r.request_code && <span className="num block text-xs select-all">{r.request_code}</span>}
                </span>
                <span className="text-xs">{r.requested_at ? shortDate(r.requested_at.slice(0, 10)) : ""}</span>
                <span className="num text-ink">{formatCents(r.amount_cents)}</span>
                <button className="text-xs link-underline" disabled={pending} onClick={() => run(`undo:${r.id}`, () => markSplitsRequested([r.id], false), "Moved back to To request")}>{isBusy(`undo:${r.id}`) && <span className="spinner mr-1" />}Undo</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Toast />
    </div>
  );
}
