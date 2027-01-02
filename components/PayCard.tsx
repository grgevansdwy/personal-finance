import Link from "next/link";
import { shortDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { benefitsMonthlyCents, contribution, nextPayday, paycheck, type PayProfile } from "@/lib/pay";

/** Overview summary of pay, benefits and the 401(k). */
export function PayCard({ profile: p, today }: { profile: PayProfile; today: string }) {
  const payday = nextPayday(today);
  const tiles = [
    { label: `Next paycheck · ${shortDate(payday)}`, cents: paycheck(p, payday).netCents, note: "Estimated take-home" },
    { label: "Health benefits", cents: benefitsMonthlyCents(p), note: `A month · ${p.benefits.map((b) => b.label).join(", ") || "none added"}` },
    { label: "Into your 401(k)", cents: contribution(p).totalCents, note: "Each paycheck, with the company match" },
  ];
  return (
    <section className="card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base">Pay &amp; benefits</h2>
        <Link href="/pay" className="link-underline text-sm">Details</Link>
      </div>
      <div className="grid gap-3 mt-4 lg:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-2xl bg-bg p-4 min-w-0">
            <p className="label">{t.label}</p>
            <p className="num text-2xl font-semibold mt-1 text-ink">{formatCents(t.cents)}</p>
            <p className="text-xs text-muted mt-2">{t.note}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
