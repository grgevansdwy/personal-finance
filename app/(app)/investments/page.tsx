import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getPortfolio } from "@/lib/portfolio";
import { credsForUser } from "@/lib/plaid/credentials";
import { getPayProfile, getSettings } from "@/lib/queries";
import { account401k } from "@/lib/pay";
import { todayInTz } from "@/lib/dates";
import { K401Card } from "@/components/K401Card";
import { InvestmentsView } from "@/components/InvestmentsView";
import { PlaidLinkButton } from "@/components/PlaidLink";
import type { HoldingRow, InvAccount, SecurityRow } from "@/lib/investments";

export const metadata = { title: "Investments · Finance" };

export default async function InvestmentsPage() {
  const { supabase, user } = await requireUser();
  const [{ portfolio, needsConsent, notEnabled, lastUpdated }, holdings, securities, creds, settings, pay] = await Promise.all([
    getPortfolio(supabase),
    supabase.from("holdings").select("account_id, plaid_security_id, quantity, price, value_cents, cost_basis_cents"),
    supabase.from("securities").select("plaid_security_id, ticker, name, type, sector"),
    credsForUser(user),
    getSettings(supabase),
    getPayProfile(supabase),
  ]);
  const accounts: InvAccount[] = portfolio.accounts.map(({ id, name, mask, subtype, institution_name, current_balance_cents }) => ({
    id, name, mask, subtype, institution_name, current_balance_cents,
  }));
  const today = todayInTz(settings.timezone);
  const k401 = pay && account401k(pay, today);
  if (k401) accounts.push(k401);
  const holdingRows = (holdings.data ?? []).map((h) => ({ ...h, quantity: Number(h.quantity), price: h.price == null ? null : Number(h.price) })) as HoldingRow[];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div>
          <h1 className="text-3xl sm:text-4xl">Investments</h1>
          <p className="text-muted mt-1.5 text-sm">
            Retirement, brokerage, and crypto accounts in one place.
            {lastUpdated ? ` Updated ${new Date(lastUpdated).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.` : ""}
          </p>
        </div>
        {creds ? <PlaidLinkButton mode="create" kind="investment" label="Link investments" /> : <Link href="/connections" className="btn btn-primary">Add Plaid keys first</Link>}
      </header>

      {needsConsent.length > 0 && (
        <div className="rounded-2xl bg-brand-soft text-ink text-sm px-4 py-3">
          To show holdings for <b>{needsConsent.join(", ")}</b>, press <b>Reconnect</b> on it in <Link href="/connections" className="link-underline">Connections</Link>. It doesn&apos;t use another bank login.
        </div>
      )}
      {notEnabled && (
        <div className="rounded-2xl bg-surface-2 text-sm px-4 py-3">
          Holdings need <b>Investments</b> turned on for your Plaid account. Request it in Plaid&apos;s dashboard (Production access), then press Reconnect in Connections.
        </div>
      )}

      {accounts.length === 0 ? (
        <section className="card p-8 text-center max-w-2xl mx-auto">
          <span className="icon-circle mx-auto" aria-hidden>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg>
          </span>
          <h2 className="text-xl mt-4">Connect your investments</h2>
          <p className="text-sm text-muted mt-2">
            Link Robinhood, Fidelity, Schwab, Vanguard, your 401(k) provider, or a crypto exchange. You&apos;ll see every account (Roth IRA, 401(k), brokerage…), every ticker, and what you&apos;ve gained, and your net worth will include them.
          </p>
          <div className="mt-5 flex justify-center">
            {creds ? <PlaidLinkButton mode="create" kind="investment" label="Link investments" /> : <Link href="/connections" className="btn btn-primary">Add Plaid keys first</Link>}
          </div>
          <p className="text-xs text-muted mt-4">Each brokerage login uses one of your 10 bank logins. Read-only: nothing can be bought, sold, or moved.</p>
        </section>
      ) : (
        <InvestmentsView accounts={accounts} holdings={holdingRows} securities={(securities.data ?? []) as SecurityRow[]} />
      )}
      {pay && k401 && <K401Card profile={pay} today={today} />}
    </div>
  );
}
