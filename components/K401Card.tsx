import Link from "next/link";
import { shortDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { contribution, estimate401k, project401k, type PayProfile } from "@/lib/pay";

const YEARS = [1, 5, 10, 20, 30];

/** How the 401(k) estimate is made up, and where it goes if nothing changes. */
export function K401Card({ profile: p, today }: { profile: PayProfile; today: string }) {
  const c = contribution(p);
  const est = estimate401k(p, today);
  return (
    <section className="card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base">401(k) estimate</h2>
        <Link href="/pay" className="link-underline text-sm">Update</Link>
      </div>
      <div className="grid gap-5 mt-2 lg:grid-cols-[2fr_3fr]">
        <div>
          <p className="num text-[2rem] leading-tight font-semibold">{formatCents(est.balanceCents)}</p>
          <p className="text-xs text-muted mt-1">
            {formatCents(p.k401_balance_cents)} on {shortDate(p.k401_balance_date)}, plus {formatCents(est.addedCents)} from {est.paychecks} paycheck{est.paychecks === 1 ? "" : "s"} and {formatCents(est.growthCents)} assumed growth.
          </p>
          <ul className="divide-y divide-line mt-3 text-sm">
            {[["You put in", c.mineCents], ["Company match", c.companyCents], ["Total each paycheck", c.totalCents], ["Total each year", c.totalCents * 24]].map(([l, v]) => (
              <li key={l} className="flex justify-between gap-3 py-2"><span>{l}</span><span className="num">{formatCents(v as number)}</span></li>
            ))}
          </ul>
        </div>
        <div>
          <p className="label">If nothing changes</p>
          <table className="w-full text-sm mt-1">
            <thead>
              <tr className="text-xs text-muted">
                <th className="text-left font-medium py-2">In</th>
                <th className="text-right font-medium py-2 pl-3">You</th>
                <th className="text-right font-medium py-2 pl-3">Company</th>
                <th className="text-right font-medium py-2 pl-3 hidden sm:table-cell">Growth</th>
                <th className="text-right font-medium py-2 pl-3">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {YEARS.map((y) => {
                const r = project401k(p, est.balanceCents, y);
                const f = (v: number) => formatCents(v, { whole: true });
                return (
                  <tr key={y}>
                    <td className="py-2 whitespace-nowrap">{y} year{y === 1 ? "" : "s"}</td>
                    <td className="num py-2 pl-3 text-right">{f(r.mineCents)}</td>
                    <td className="num py-2 pl-3 text-right">{f(r.companyCents)}</td>
                    <td className="num py-2 pl-3 text-right hidden sm:table-cell">{f(r.growthCents)}</td>
                    <td className="num py-2 pl-3 text-right font-semibold">{f(r.totalCents)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-muted mt-3">
        Assumes {p.growth_pct}% growth a year, the same pay, no fees, and that you keep the full match. Real returns go up and down. Counted in your invested total and net worth.
      </p>
    </section>
  );
}
