"use client";

import Link from "next/link";
import { useState } from "react";
import { setAutopay } from "@/app/actions";
import { formatCents, parseDollarsToCents } from "@/lib/money";
import { shortDate } from "@/lib/dates";
import { autopayAmount, paymentStatus, type AutopayMode, type CardRow, type PaymentStatus } from "@/lib/networth";
import { useBusy } from "@/components/useBusy";
import { useToast } from "@/components/useToast";

const AUTOPAY_LABEL: Record<AutopayMode, string> = {
  unknown: "Autopay: not set",
  off: "No autopay",
  minimum: "Autopay: minimum",
  statement: "Autopay: statement balance",
  full: "Autopay: full balance",
  fixed: "Autopay: fixed amount",
};

function rank(s: PaymentStatus): number {
  if (s.kind === "overdue") return -1000;
  if (s.kind === "due" || s.kind === "partly_paid") return s.days ?? 500;
  if (s.kind === "no_data") return 2000;
  return 1000;
}

function StatusPill({ s }: { s: PaymentStatus }) {
  switch (s.kind) {
    case "overdue":
      return <span className="badge chip-down">Overdue{s.dueDate ? ` · was due ${shortDate(s.dueDate)}` : ""}</span>;
    case "due":
      return (
        <span className={`badge ${s.days != null && s.days <= 5 ? "bg-brand-soft text-brand" : ""}`}>
          {s.dueDate ? `Due ${shortDate(s.dueDate)}` : "Due"}
          {s.days != null ? ` · ${s.days === 0 ? "today" : s.days === 1 ? "tomorrow" : `in ${s.days} days`}` : ""}
        </span>
      );
    case "partly_paid":
      return <span className="badge bg-brand-soft text-brand">Paid {formatCents(s.amountCents)} · rest due{s.dueDate ? ` ${shortDate(s.dueDate)}` : ""}</span>;
    case "min_paid":
      return <span className="badge chip-up">Minimum paid · {formatCents(s.amountCents)} on {shortDate(s.date)}</span>;
    case "paid":
      return <span className="badge chip-up">Paid ✓ {formatCents(s.amountCents)} on {shortDate(s.date)}</span>;
    case "nothing_due":
      return <span className="badge">Nothing due</span>;
    default:
      return <span className="badge">No due date yet</span>;
  }
}

function AutopayControl({ card }: { card: CardRow }) {
  const { pending, begin } = useBusy();
  const { toast, Toast } = useToast();
  const [mode, setMode] = useState<AutopayMode>(card.autopay);
  const [fixed, setFixed] = useState(card.autopay_fixed_cents ? (card.autopay_fixed_cents / 100).toFixed(2) : "");

  function save(next: AutopayMode, fixedText = fixed) {
    const fixedCents = next === "fixed" ? parseDollarsToCents(fixedText) : null;
    if (next === "fixed" && !fixedCents) return; // wait for a valid amount
    begin("autopay", async () => {
      const r = await setAutopay({ accountId: card.id, mode: next, fixedCents });
      if (!r.ok) { toast(r.error, "error"); setMode(card.autopay); }
    });
  }

  return (
    <div className="flex items-center gap-2" aria-busy={pending}>
      <select
        className="input !py-1 !px-2 text-xs w-auto"
        value={mode}
        disabled={pending}
        aria-label={`Autopay for ${card.name}`}
        onChange={(e) => { const m = e.target.value as AutopayMode; setMode(m); if (m !== "fixed" || fixed) save(m); }}
      >
        {(Object.keys(AUTOPAY_LABEL) as AutopayMode[]).map((m) => <option key={m} value={m}>{AUTOPAY_LABEL[m]}</option>)}
      </select>
      {mode === "fixed" && (
        <input
          className="input !py-1 !px-2 text-xs w-24 num"
          inputMode="decimal"
          placeholder="$ amount"
          value={fixed}
          onChange={(e) => setFixed(e.target.value)}
          onBlur={() => save("fixed")}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        />
      )}
      {pending && <span className="spinner" />}
      <Toast />
    </div>
  );
}

export function CreditCardsPanel({ cards, today, needsReconnect, notEnabled }: { cards: CardRow[]; today: string; needsReconnect: string[]; notEnabled: boolean }) {
  const rows = cards
    .map((c) => ({ c, s: paymentStatus(c.details, today) }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.c.name.localeCompare(b.c.name));
  const owed = cards.reduce((a, c) => a + Math.max(c.current_balance_cents ?? 0, 0), 0);
  const withLimit = cards.filter((c) => c.credit_limit_cents && c.credit_limit_cents > 0);
  const limit = withLimit.reduce((a, c) => a + c.credit_limit_cents!, 0);
  const used = withLimit.reduce((a, c) => a + Math.max(c.current_balance_cents ?? 0, 0), 0);
  const util = limit > 0 ? used / limit : null;

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label">Credit cards</p>
          <p className="num text-[2rem] leading-tight font-semibold mt-1 text-ink">{formatCents(owed)}</p>
          <p className="text-xs text-muted">owed across {cards.length} card{cards.length === 1 ? "" : "s"}</p>
        </div>
        {util != null && (
          <div className="min-w-40">
            <p className="text-xs text-muted flex justify-between"><span>Credit used</span><span className="num text-ink font-medium">{Math.round(util * 100)}%</span></p>
            <div className="mt-1.5 h-2 rounded-full overflow-hidden" style={{ background: "repeating-linear-gradient(135deg, var(--p-line) 0 4px, transparent 4px 8px)" }}>
              <div className={`h-full rounded-full ${util > 0.3 ? "bg-brand" : "bg-ink"}`} style={{ width: `${Math.min(util, 1) * 100}%` }} />
            </div>
            <p className="text-[11px] text-muted mt-1">of {formatCents(limit, { whole: true })} limit{util > 0.3 ? " · under 30% is best for credit scores" : ""}</p>
          </div>
        )}
      </div>

      <ul className="mt-4 divide-y divide-line">
        {rows.map(({ c, s }) => {
          const d = c.details;
          const auto = autopayAmount(c.autopay, c.autopay_fixed_cents, d, c.current_balance_cents);
          const showAuto = auto != null && (s.kind === "due" || s.kind === "partly_paid");
          const cardUtil = c.credit_limit_cents ? Math.max(c.current_balance_cents ?? 0, 0) / c.credit_limit_cents : null;
          return (
            <li key={c.id} className="py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-ink truncate">{c.name}{c.mask ? <span className="text-muted font-normal"> ••{c.mask}</span> : null}</p>
                  <p className="text-xs text-muted">{c.institution_name}</p>
                </div>
                <StatusPill s={s} />
              </div>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-1 text-xs">
                <div><dt className="text-muted">Balance now</dt><dd className="num text-ink">{c.current_balance_cents == null ? "—" : formatCents(c.current_balance_cents)}</dd></div>
                <div><dt className="text-muted">Statement</dt><dd className="num text-ink">{d?.last_statement_balance_cents == null ? "—" : formatCents(d.last_statement_balance_cents)}</dd></div>
                <div><dt className="text-muted">Minimum</dt><dd className="num text-ink">{d?.minimum_payment_cents == null ? "—" : formatCents(d.minimum_payment_cents)}</dd></div>
                <div>
                  <dt className="text-muted">{d?.purchase_apr != null ? "APR · used" : "Used"}</dt>
                  <dd className="num text-ink">
                    {d?.purchase_apr != null ? `${d.purchase_apr}%` : ""}
                    {d?.purchase_apr != null && cardUtil != null ? " · " : ""}
                    {cardUtil != null ? `${Math.round(cardUtil * 100)}%` : d?.purchase_apr == null ? "—" : ""}
                  </dd>
                </div>
              </dl>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <AutopayControl card={c} />
                {showAuto && (
                  <p className="text-xs text-muted">
                    Autopay will pay <span className="num text-ink">{formatCents(auto!)}</span>
                    {d?.next_payment_due_date ? ` by ${shortDate(d.next_payment_due_date)}` : ""}
                  </p>
                )}
                {c.autopay === "minimum" && d?.purchase_apr != null && (d.last_statement_balance_cents ?? 0) > (d.minimum_payment_cents ?? 0) && (
                  <p className="text-xs text-neg">Paying only the minimum means interest at {d.purchase_apr}%</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {needsReconnect.length > 0 && (
        <p className="text-xs text-muted mt-3 rounded-2xl bg-bg px-3 py-2">
          To show due dates and statements for <b className="text-ink">{needsReconnect.join(", ")}</b>, press <b className="text-ink">Reconnect</b> on it in{" "}
          <Link href="/connections" className="link-underline text-ink">Connections</Link>. It takes a minute and doesn&apos;t use another bank login.
        </p>
      )}
      {notEnabled && (
        <p className="text-xs text-muted mt-3 rounded-2xl bg-bg px-3 py-2">
          Due dates aren&apos;t available yet: your Plaid account doesn&apos;t have <b className="text-ink">Liabilities</b> turned on. Request it in Plaid&apos;s dashboard (Production access), then press Reconnect on the bank in Connections.
        </p>
      )}
      <p className="text-[11px] text-muted mt-2">Due dates and statements come from your bank. Banks don&apos;t share autopay settings, so pick yours above.</p>
    </section>
  );
}
