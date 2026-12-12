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

// Card faces rotate through the app palette; the same bank always gets the same face.
const FACES = [
  { bg: "linear-gradient(135deg, #151515 0%, #3b3b38 100%)", ink: "#ffffff", sub: "rgba(255,255,255,0.7)" },
  { bg: "linear-gradient(135deg, #ec5b2c 0%, #f39069 100%)", ink: "#ffffff", sub: "rgba(255,255,255,0.8)" },
  { bg: "linear-gradient(135deg, #5c5c57 0%, #9a9a94 100%)", ink: "#ffffff", sub: "rgba(255,255,255,0.75)" },
  { bg: "linear-gradient(135deg, #2a1a14 0%, #7a3a22 100%)", ink: "#ffffff", sub: "rgba(255,255,255,0.75)" },
];
function faceFor(key: string) {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return FACES[h % FACES.length];
}

function CardFace({ c, s }: { c: CardRow; s: PaymentStatus }) {
  const f = faceFor(c.institution_name || c.name);
  const util = c.credit_limit_cents ? Math.max(c.current_balance_cents ?? 0, 0) / c.credit_limit_cents : null;
  return (
    <div className="relative rounded-[22px] p-5 aspect-[1.586/1] flex flex-col justify-between overflow-hidden shadow-sm" style={{ background: f.bg, color: f.ink }}>
      {/* soft circles for depth */}
      <span className="absolute -right-10 -top-12 size-40 rounded-full" style={{ background: "rgba(255,255,255,0.08)" }} aria-hidden />
      <span className="absolute -right-2 top-14 size-28 rounded-full" style={{ background: "rgba(255,255,255,0.06)" }} aria-hidden />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs truncate" style={{ color: f.sub }}>{c.institution_name}</p>
          <p className="font-semibold truncate">{c.name}</p>
        </div>
        {/* chip */}
        <span className="shrink-0 w-9 h-7 rounded-md" style={{ background: "linear-gradient(135deg, #f5d98b, #c9a24a)" }} aria-hidden />
      </div>
      <div className="relative">
        <p className="text-[11px]" style={{ color: f.sub }}>Balance</p>
        <p className="num text-[1.7rem] leading-tight font-semibold">{c.current_balance_cents == null ? "—" : formatCents(c.current_balance_cents)}</p>
      </div>
      <div className="relative flex items-end justify-between gap-3">
        <p className="num tracking-[0.2em] text-sm" style={{ color: f.sub }}>•••• {c.mask ?? "····"}</p>
        {util != null && (
          <div className="w-24">
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.25)" }}>
              <div className="h-full rounded-full" style={{ width: `${Math.min(util, 1) * 100}%`, background: f.ink }} />
            </div>
            <p className="text-[10px] mt-1 text-right" style={{ color: f.sub }}>{Math.round(util * 100)}% of {formatCents(c.credit_limit_cents!, { whole: true })}</p>
          </div>
        )}
      </div>
      {s.kind === "overdue" && <span className="absolute top-3 left-1/2 -translate-x-1/2 badge chip-down">Overdue</span>}
    </div>
  );
}

function CardTile({ c, s }: { c: CardRow; s: PaymentStatus }) {
  const d = c.details;
  const auto = autopayAmount(c.autopay, c.autopay_fixed_cents, d, c.current_balance_cents);
  const showAuto = auto != null && (s.kind === "due" || s.kind === "partly_paid");
  return (
    <li className="card p-3 flex flex-col gap-3">
      <CardFace c={c} s={s} />
      <div className="px-2 space-y-3">
        <StatusPill s={s} />
        <dl className="grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-2xl bg-bg px-3 py-2"><dt className="text-muted">Statement</dt><dd className="num text-ink font-medium">{d?.last_statement_balance_cents == null ? "—" : formatCents(d.last_statement_balance_cents)}</dd></div>
          <div className="rounded-2xl bg-bg px-3 py-2"><dt className="text-muted">Minimum</dt><dd className="num text-ink font-medium">{d?.minimum_payment_cents == null ? "—" : formatCents(d.minimum_payment_cents)}</dd></div>
          <div className="rounded-2xl bg-bg px-3 py-2"><dt className="text-muted">APR</dt><dd className="num text-ink font-medium">{d?.purchase_apr == null ? "—" : `${d.purchase_apr}%`}</dd></div>
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <AutopayControl card={c} />
          {showAuto && (
            <p className="text-xs text-muted">
              Autopay pays <span className="num text-ink">{formatCents(auto!)}</span>
              {d?.next_payment_due_date ? ` by ${shortDate(d.next_payment_due_date)}` : ""}
            </p>
          )}
        </div>
        {c.autopay === "minimum" && d?.purchase_apr != null && (d.last_statement_balance_cents ?? 0) > (d.minimum_payment_cents ?? 0) && (
          <p className="text-xs text-neg -mt-1 pb-1">Paying only the minimum means interest at {d.purchase_apr}%</p>
        )}
      </div>
    </li>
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
  const dueSoon = rows.filter(({ s }) => s.kind === "overdue" || ((s.kind === "due" || s.kind === "partly_paid") && s.days != null && s.days <= 7));
  const dueSoonCents = dueSoon.reduce((a, { c }) => a + (c.details?.last_statement_balance_cents ?? 0), 0);

  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        <div className="col-span-2 sm:col-span-1 rounded-3xl p-5 bg-brand text-brand-ink">
          <p className="text-sm font-medium text-brand-ink/85">Total owed</p>
          <p className="num text-[2rem] leading-tight font-semibold mt-3">{formatCents(owed)}</p>
          <p className="text-xs text-brand-ink/80 mt-3">across {cards.length} card{cards.length === 1 ? "" : "s"}</p>
        </div>
        <div className="card p-5">
          <p className="label">Due in the next 7 days</p>
          <p className="num text-2xl sm:text-[2rem] leading-tight font-semibold mt-3 text-ink">{dueSoon.length ? formatCents(dueSoonCents) : "Nothing"}</p>
          <p className="text-xs text-muted mt-3">{dueSoon.length ? `${dueSoon.length} card${dueSoon.length === 1 ? "" : "s"} · statement balances` : "You're all set this week"}</p>
        </div>
        <div className="card p-5">
          <p className="label">Credit used</p>
          <p className="num text-2xl sm:text-[2rem] leading-tight font-semibold mt-3 text-ink">{util == null ? "—" : `${Math.round(util * 100)}%`}</p>
          {util != null && (
            <>
              <div className="mt-3 h-2 rounded-full overflow-hidden" style={{ background: "repeating-linear-gradient(135deg, var(--p-line) 0 4px, transparent 4px 8px)" }}>
                <div className={`h-full rounded-full ${util > 0.3 ? "bg-brand" : "bg-ink"}`} style={{ width: `${Math.min(util, 1) * 100}%` }} />
              </div>
              <p className="text-[11px] text-muted mt-1.5">of {formatCents(limit, { whole: true })}{util > 0.3 ? " · under 30% is best for your credit score" : ""}</p>
            </>
          )}
        </div>
      </section>

      {needsReconnect.length > 0 && (
        <p className="text-sm rounded-2xl bg-brand-soft text-ink px-4 py-3">
          To show due dates for <b>{needsReconnect.join(", ")}</b>, press <b>Reconnect</b> on it in{" "}
          <Link href="/connections" className="link-underline">Connections</Link>. It takes a minute and doesn&apos;t use another bank login.
        </p>
      )}
      {notEnabled && (
        <p className="text-sm rounded-2xl bg-surface-2 px-4 py-3">
          Due dates need <b>Liabilities</b> turned on for your Plaid account. Request it in Plaid&apos;s dashboard (Production access), then press Reconnect in Connections.
        </p>
      )}

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map(({ c, s }) => <CardTile key={c.id} c={c} s={s} />)}
      </ul>
      <p className="text-[11px] text-muted">Due dates and statements come from your bank. Banks don&apos;t share autopay settings, so pick yours on each card.</p>
    </div>
  );
}
