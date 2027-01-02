import { shortDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { benefitsMonthlyCents, nextPayday, paycheck, type PayProfile } from "@/lib/pay";

export function PayView({ profile: p, today }: { profile: PayProfile; today: string }) {
  const payday = nextPayday(today);
  const last = paycheck(p, p.paystub_date);
  const next = paycheck(p, payday);
  const monthly = benefitsMonthlyCents(p);
  const out = (cents: number) => formatCents(cents === 0 ? 0 : -cents);
  const rows = [
    { label: "Gross pay", last: formatCents(last.grossCents), next: formatCents(next.grossCents) },
    ...p.taxes.map((t) => ({ label: t.label, last: out(t.cents), next: out(t.cents) })),
    { label: `401(k), ${p.k401_pct}%`, last: out(last.k401Cents), next: out(next.k401Cents) },
    { label: "Health benefits", last: out(last.benefitsCents), next: out(next.benefitsCents) },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-2 items-start">
        <section className="card p-5">
          <h2 className="text-base">Paycheck</h2>
          <table className="w-full text-sm mt-3">
            <thead>
              <tr className="label">
                <th className="text-left font-medium pb-2"><span className="sr-only">Item</span></th>
                <th className="text-right font-medium pb-2 pl-3">{shortDate(p.paystub_date)}</th>
                <th className="text-right font-medium pb-2 pl-3">{shortDate(payday)}, est.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="py-2">{r.label}</td>
                  <td className="num py-2 pl-3 text-right whitespace-nowrap">{r.last}</td>
                  <td className="num py-2 pl-3 text-right whitespace-nowrap">{r.next}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="py-2">Take-home</td>
                <td className="num py-2 pl-3 text-right whitespace-nowrap">{formatCents(last.netCents)}</td>
                <td className="num py-2 pl-3 text-right whitespace-nowrap">{formatCents(next.netCents)}</td>
              </tr>
            </tbody>
          </table>
          <p className="text-xs text-muted mt-3">The estimate reuses the last paystub&apos;s taxes. If benefits come out before tax, take-home will be a little higher.</p>
        </section>

        <section className="card p-5">
          <h2 className="text-base">Health benefits</h2>
          <p className="num text-[2rem] leading-tight font-semibold mt-2">{formatCents(monthly)}<span className="text-sm font-normal text-muted"> / month</span></p>
          <p className="text-xs text-muted mt-1">{formatCents(Math.round(monthly / 2))} each paycheck · {formatCents(monthly * 12)} a year · from {shortDate(p.benefits_start)}</p>
          <ul className="divide-y divide-line mt-3">
            {p.benefits.map((b, i) => (
              <li key={i} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block">{b.label}</span>
                  <span className="block text-xs text-muted">{b.detail}</span>
                </span>
                <span className="num shrink-0">{formatCents(b.cents)}</span>
              </li>
            ))}
          </ul>
          {p.benefits.length === 0 && <p className="text-sm text-muted">No plans added.</p>}
        </section>
    </div>
  );
}
