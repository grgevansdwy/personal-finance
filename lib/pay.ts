// Paycheck, benefits and the 401(k) estimate. Pure functions.
// Pay is twice a month: the 15th and the last day, or the weekday before if that's a weekend.
import { addMonths, daysBetween, monthOf, monthRange } from "@/lib/dates";
import type { InvAccount } from "@/lib/investments";

export type PayLine = { label: string; detail: string; cents: number };
export type PayProfile = {
  paystub_date: string;
  gross_cents: number;
  taxes: PayLine[];
  benefits: PayLine[];
  benefits_start: string;
  k401_provider: string;
  k401_pct: number;
  match_pct: number;
  match_up_to_pct: number;
  k401_balance_cents: number;
  k401_balance_date: string;
  growth_pct: number;
};

const PAYDAYS_PER_YEAR = 24;
const total = (lines: PayLine[]) => lines.reduce((t, l) => t + l.cents, 0);

function weekdayOnOrBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const back = d.getUTCDay() === 6 ? 1 : d.getUTCDay() === 0 ? 2 : 0;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** Paydays after `after`, up to and including `to`. */
export function paydaysBetween(after: string, to: string): string[] {
  const out: string[] = [];
  for (let m = monthOf(after); m <= monthOf(to); m = addMonths(m, 1)) {
    for (const d of [`${m}-15`, monthRange(m).to]) {
      const p = weekdayOnOrBefore(d);
      if (p > after && p <= to) out.push(p);
    }
  }
  return out;
}

export function nextPayday(today: string): string {
  return paydaysBetween(today, monthRange(addMonths(monthOf(today), 1)).to)[0];
}

/** What one paycheck puts in the 401(k): from me, and from the company. */
export function contribution(p: PayProfile) {
  const mine = Math.round((p.gross_cents * p.k401_pct) / 100);
  const matched = Math.min(p.k401_pct, p.match_up_to_pct);
  const company = Math.round((p.gross_cents * matched * p.match_pct) / 10_000);
  return { mineCents: mine, companyCents: company, totalCents: mine + company };
}

/** One paycheck on `payday`. Taxes are the last paystub's, so a future one is an estimate. */
export function paycheck(p: PayProfile, payday: string) {
  const taxesCents = total(p.taxes);
  const k401Cents = contribution(p).mineCents;
  const benefitsCents = payday >= p.benefits_start ? Math.round(total(p.benefits) / 2) : 0;
  return { grossCents: p.gross_cents, taxesCents, k401Cents, benefitsCents, netCents: p.gross_cents - taxesCents - k401Cents - benefitsCents };
}

export const benefitsMonthlyCents = (p: PayProfile) => total(p.benefits);

/** Known balance + every contribution since, each growing at the yearly rate. */
export function estimate401k(p: PayProfile, today: string) {
  const grow = (cents: number, from: string) => cents * (1 + p.growth_pct / 100) ** (Math.max(daysBetween(from, today), 0) / 365);
  const c = contribution(p);
  const paydays = paydaysBetween(p.k401_balance_date, today);
  const addedCents = paydays.length * c.totalCents;
  const balanceCents = Math.round(paydays.reduce((t, d) => t + grow(c.totalCents, d), grow(p.k401_balance_cents, p.k401_balance_date)));
  return { balanceCents, addedCents, growthCents: balanceCents - p.k401_balance_cents - addedCents, paychecks: paydays.length };
}

/** Balance after `years`, if pay and contributions never change. */
export function project401k(p: PayProfile, startCents: number, years: number) {
  const c = contribution(p);
  const n = years * PAYDAYS_PER_YEAR;
  const step = (1 + p.growth_pct / 100) ** (1 / PAYDAYS_PER_YEAR);
  let bal = startCents;
  for (let i = 0; i < n; i++) bal = bal * step + c.totalCents;
  const totalCents = Math.round(bal);
  const mineCents = n * c.mineCents;
  const companyCents = n * c.companyCents;
  return { years, mineCents, companyCents, growthCents: totalCents - startCents - mineCents - companyCents, totalCents };
}

/** Estimated balance on any day. Before the known balance, it works backwards (never below zero). */
function balance401kOn(p: PayProfile, date: string): number {
  if (date >= p.k401_balance_date) return estimate401k(p, date).balanceCents;
  const back = (cents: number, from: string) => cents / (1 + p.growth_pct / 100) ** (daysBetween(date, from) / 365);
  const c = contribution(p).totalCents;
  const added = paydaysBetween(date, p.k401_balance_date).reduce((t, d) => t + back(c, d), 0);
  return Math.max(Math.round(back(p.k401_balance_cents, p.k401_balance_date) - added), 0);
}

const K401_ID = "estimated-401k";

/** The estimate as an investment account, or null if there is no 401(k). */
export function account401k(p: PayProfile, today: string): InvAccount | null {
  if (p.k401_pct === 0 && p.k401_balance_cents === 0) return null;
  return {
    id: K401_ID, name: "401(k)", mask: null, subtype: "401k",
    institution_name: p.k401_provider || "From your paystub",
    current_balance_cents: balance401kOn(p, today), estimated: true,
  };
}

/** One estimated balance per day, for the net worth chart. */
export function snapshots401k(p: PayProfile, from: string, to: string) {
  return Array.from({ length: Math.max(daysBetween(from, to) + 1, 0) }, (_, i) => {
    const date = new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    return { account_id: K401_ID, snapshot_date: date, current_balance_cents: balance401kOn(p, date) };
  });
}
