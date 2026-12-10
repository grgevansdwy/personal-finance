import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Cadence = "weekly" | "monthly" | "quarterly" | "yearly";
export type Subscription = {
  key: string;
  name: string;
  logoUrl: string | null;
  cadence: Cadence;
  /** Your share of the latest charge, in cents (positive). */
  amountCents: number;
  /** Cost normalized to one month, in cents (positive). */
  monthlyCents: number;
  lastDate: string;
  nextDate: string;
  count: number;
  /** Category of the latest charge. */
  categoryId: string | null;
  /** Lowercased bank text of the latest charge, usable as a "contains" rule. */
  matchValue: string;
};

const BANDS: Record<Cadence, { min: number; max: number; days: number; perMonth: number }> = {
  weekly: { min: 6, max: 8, days: 7, perMonth: 52 / 12 },
  monthly: { min: 26, max: 35, days: 30, perMonth: 1 },
  quarterly: { min: 84, max: 98, days: 91, perMonth: 1 / 3 },
  yearly: { min: 350, max: 380, days: 365, perMonth: 1 / 12 },
};

type Row = {
  name: string;
  merchant_name: string | null;
  user_name: string | null;
  amount_cents: number;
  user_amount_cents: number | null;
  txn_date: string;
  user_date: string | null;
  logo_url: string | null;
  user_kind: string | null;
  auto_kind: string;
  user_category_id: string | null;
  auto_category_id: string | null;
  splits: { amount_cents: number }[] | null;
};

const MONTHS = { weekly: 0, monthly: 1, quarterly: 3, yearly: 12 } as const;
/** Same day of month n months later, clamped to the month's last day (Jan 31 → Feb 28). */
function addCalendarMonths(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

const DAY = 86_400_000;
const toDays = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY;
const fromDays = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/** "NETFLIX.COM 8443 #123" and "Netflix.com" group together. */
export function subscriptionKey(name: string) {
  return name.toLowerCase().replace(/[#*]\S*/g, " ").replace(/\d+/g, " ").replace(/[^a-z&+ ]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Finds charges that repeat on a steady schedule with a steady price, from the last
 * 13 months of history (including months before the start date). Uses your edited
 * name/date/amount and your share after splits. Only still-active ones are returned.
 */
export async function detectSubscriptions(db: SupabaseClient, today: string): Promise<Subscription[]> {
  const since = fromDays(toDays(today) - 400);
  const rows: Row[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db
      .from("transactions")
      .select("name, merchant_name, user_name, amount_cents, user_amount_cents, txn_date, user_date, logo_url, user_kind, auto_kind, user_category_id, auto_category_id, splits(amount_cents), accounts!inner(is_hidden)")
      .is("removed_at", null)
      .eq("pending", false)
      .eq("accounts.is_hidden", false)
      .gte("txn_date", since)
      .order("txn_date", { ascending: true })
      .range(offset, offset + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as unknown as Row[]));
    if (!data || data.length < 1000) break;
  }

  const groups = new Map<string, { name: string; logo: string | null; categoryId: string | null; matchValue: string; charges: { day: number; date: string; cents: number }[] }>();
  for (const r of rows) {
    if ((r.user_kind ?? r.auto_kind) !== "expense") continue;
    const total = r.user_amount_cents ?? r.amount_cents;
    const mine = -(total + (r.splits ?? []).reduce((a, s) => a + s.amount_cents, 0));
    if (mine <= 0) continue;
    const name = r.user_name ?? r.merchant_name ?? r.name;
    const key = subscriptionKey(name);
    if (!key) continue;
    const date = r.user_date ?? r.txn_date;
    const g = groups.get(key) ?? { name, logo: null, categoryId: null, matchValue: "", charges: [] };
    g.name = name; // latest values win (rows are oldest first)
    g.categoryId = r.user_category_id ?? r.auto_category_id;
    g.matchValue = (r.merchant_name ?? r.name).toLowerCase().replace(/\s*[#*]?\d{3,}.*$/, "").trim();
    g.logo = r.logo_url ?? g.logo;
    g.charges.push({ day: toDays(date), date, cents: mine });
    groups.set(key, g);
  }

  const now = toDays(today);
  const out: Subscription[] = [];
  for (const [key, g] of groups) {
    const cs = g.charges.sort((a, b) => a.day - b.day);
    if (cs.length < 2) continue;
    const gaps = cs.slice(1).map((c, i) => c.day - cs[i].day);
    const gap = median(gaps);
    const cadence = (Object.keys(BANDS) as Cadence[]).find((k) => gap >= BANDS[k].min && gap <= BANDS[k].max);
    if (!cadence) continue;
    const band = BANDS[cadence];
    // Most gaps must fit the schedule (a skipped or doubled month is tolerated with enough history).
    const onSchedule = gaps.filter((d) => d >= band.min && d <= band.max).length;
    if (onSchedule < Math.max(1, Math.ceil(gaps.length * 0.75))) continue;
    // Price must be steady: tight with only two charges, looser once a pattern is clear.
    const recent = cs.slice(-6).map((c) => c.cents);
    const mid = median(recent);
    const tol = cs.length === 2 ? Math.max(mid * 0.05, 100) : Math.max(mid * 0.15, 200);
    if (recent.some((c) => Math.abs(c - mid) > tol)) continue;
    if (cadence === "weekly" && cs.length < 4) continue; // weekly lookalikes (groceries, gas) need more proof
    const last = cs[cs.length - 1];
    if (now - last.day > band.max * 1.5) continue; // stopped: probably cancelled
    const step = (d: string, n: number) => (cadence === "weekly" ? fromDays(toDays(d) + 7 * n) : addCalendarMonths(d, n * MONTHS[cadence]));
    let k = 1;
    while (toDays(step(last.date, k)) < now) k++;
    const next = toDays(step(last.date, k));
    out.push({
      key,
      name: g.name,
      logoUrl: g.logo,
      cadence,
      amountCents: last.cents,
      monthlyCents: Math.round(last.cents * band.perMonth),
      lastDate: last.date,
      nextDate: fromDays(next),
      count: cs.length,
      categoryId: g.categoryId,
      matchValue: g.matchValue,
    });
  }
  return out.sort((a, b) => b.monthlyCents - a.monthlyCents);
}
