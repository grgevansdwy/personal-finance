"use client";

import { useState, useTransition } from "react";
import { savePayProfile } from "@/app/actions";
import { useToast } from "@/components/useToast";
import { parseDollarsToCents } from "@/lib/money";
import type { PayLine, PayProfile } from "@/lib/pay";

type Row = { label: string; detail: string; amount: string };
const dollars = (cents: number) => (cents / 100).toFixed(2);
const toRows = (lines: PayLine[]): Row[] => lines.map((l) => ({ label: l.label, detail: l.detail, amount: dollars(l.cents) }));

function toLines(rows: Row[]): PayLine[] | null {
  const out: PayLine[] = [];
  for (const r of rows) {
    if (!r.label.trim() && !r.amount.trim()) continue;
    const cents = parseDollarsToCents(r.amount);
    if (!r.label.trim() || cents === null) return null;
    out.push({ label: r.label.trim(), detail: r.detail.trim(), cents });
  }
  return out;
}

function Field({ label, ...props }: { label: string } & React.ComponentProps<"input">) {
  return (
    <label className="block min-w-0">
      <span className="text-xs text-muted">{label}</span>
      <input {...props} required className="input w-full mt-1" />
    </label>
  );
}

function Lines({ title, rows, set, withDetail }: { title: string; rows: Row[]; set: (r: Row[]) => void; withDetail?: boolean }) {
  const edit = (i: number, patch: Partial<Row>) => set(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <fieldset className="space-y-2">
      <legend className="label mb-2">{title}</legend>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap sm:flex-nowrap gap-2">
          <input className="input flex-1" aria-label={`${title}: name`} placeholder="Name" value={r.label} onChange={(e) => edit(i, { label: e.target.value })} />
          {withDetail && <input className="input order-last sm:order-none w-full sm:w-auto sm:flex-[2]" aria-label={`${title}: details`} placeholder="Plan details" value={r.detail} onChange={(e) => edit(i, { detail: e.target.value })} />}
          <input className="input w-24" inputMode="decimal" aria-label={`${title}: amount`} placeholder="0.00" value={r.amount} onChange={(e) => edit(i, { amount: e.target.value })} />
          <button type="button" className="btn btn-ghost px-3" aria-label={`Remove ${r.label || "row"}`} onClick={() => set(rows.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="btn btn-sm" onClick={() => set([...rows, { label: "", detail: "", amount: "" }])}>Add</button>
    </fieldset>
  );
}

export function PayForm({ profile: p, today }: { profile: PayProfile | null; today: string }) {
  const [pending, start] = useTransition();
  const { toast, Toast } = useToast();
  const [taxes, setTaxes] = useState(toRows(p?.taxes ?? []));
  const [benefits, setBenefits] = useState(toRows(p?.benefits ?? []));

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const text = (k: string) => String(f.get(k) ?? "");
        const gross = parseDollarsToCents(text("gross"));
        const balance = parseDollarsToCents(text("balance"));
        const t = toLines(taxes);
        const b = toLines(benefits);
        if (gross === null || balance === null || !t || !b) return toast("Check the amounts, like 1234.56, and give each row a name", "error");
        start(async () => {
          const r = await savePayProfile({
            paystub_date: text("paystub_date"), gross_cents: gross, taxes: t, benefits: b, benefits_start: text("benefits_start"),
            k401_provider: text("k401_provider"), k401_pct: Number(text("k401_pct")), match_pct: Number(text("match_pct")), match_up_to_pct: Number(text("match_up_to_pct")),
            k401_balance_cents: balance, k401_balance_date: text("k401_balance_date"), growth_pct: Number(text("growth_pct")),
          });
          toast(r.ok ? "Saved" : r.error, r.ok ? "info" : "error");
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Paystub date" name="paystub_date" type="date" defaultValue={p?.paystub_date ?? today} />
        <Field label="Gross pay per paycheck" name="gross" inputMode="decimal" defaultValue={p ? dollars(p.gross_cents) : ""} />
        <Field label="Benefits start" name="benefits_start" type="date" defaultValue={p?.benefits_start ?? today} />
      </div>
      <Lines title="Taxes per paycheck" rows={taxes} set={setTaxes} />
      <Lines title="Benefits per month" rows={benefits} set={setBenefits} withDetail />
      <fieldset>
        <legend className="label mb-2">401(k)</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block min-w-0 sm:col-span-3">
            <span className="text-xs text-muted">Provider</span>
            <input className="input w-full mt-1" name="k401_provider" maxLength={80} defaultValue={p?.k401_provider ?? ""} />
          </label>
          <Field label="You put in (% of pay)" name="k401_pct" type="number" step="0.01" min="0" max="100" defaultValue={p?.k401_pct ?? 0} />
          <Field label="Company matches (%)" name="match_pct" type="number" step="0.01" min="0" max="999" defaultValue={p?.match_pct ?? 0} />
          <Field label="Up to (% of pay)" name="match_up_to_pct" type="number" step="0.01" min="0" max="100" defaultValue={p?.match_up_to_pct ?? 0} />
          <Field label="Known balance" name="balance" inputMode="decimal" defaultValue={dollars(p?.k401_balance_cents ?? 0)} />
          <Field label="Balance as of" name="k401_balance_date" type="date" defaultValue={p?.k401_balance_date ?? today} />
          <Field label="Assumed growth (% a year)" name="growth_pct" type="number" step="0.01" min="0" max="20" defaultValue={p?.growth_pct ?? 7} />
        </div>
        <p className="text-xs text-muted mt-2">To correct the estimate, enter the balance your 401(k) provider shows and its date.</p>
      </fieldset>
      <button className="btn btn-primary" disabled={pending} aria-busy={pending}>Save</button>
      <Toast />
    </form>
  );
}
