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
  /** True when the cadence is a guess (only one charge so far). */
  cadenceGuessed: boolean;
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

type Charge = { day: number; date: string; bank: number; mine: number; categoryId: string | null };
type Group = { name: string; logo: string | null; matchValue: string; charges: Charge[]; refunds: { day: number; bank: number }[] };

async function loadGroups(db: SupabaseClient, today: string) {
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
  const groups = new Map<string, Group>();
  for (const r of rows) {
    const kind = r.user_kind ?? r.auto_kind;
    if (kind === "transfer" || kind === "excluded") continue;
    const bank = r.user_amount_cents ?? r.amount_cents;
    const name = r.user_name ?? r.merchant_name ?? r.name;
    const key = subscriptionKey(name);
    if (!key) continue;
    const date = r.user_date ?? r.txn_date;
    const g = groups.get(key) ?? { name, logo: null, matchValue: "", charges: [], refunds: [] };
    if (bank > 0) { g.refunds.push({ day: toDays(date), bank }); groups.set(key, g); continue; }
    const mine = -(bank + (r.splits ?? []).reduce((a, x) => a + x.amount_cents, 0));
    if (mine <= 0) continue;
    g.name = name; // latest values win (rows are oldest first)
    g.logo = r.logo_url ?? g.logo;
    g.matchValue = (r.merchant_name ?? r.name).toLowerCase().replace(/\s*[#*]?\d{3,}.*$/, "").trim();
    g.charges.push({ day: toDays(date), date, bank: -bank, mine, categoryId: r.user_category_id ?? r.auto_category_id });
    groups.set(key, g);
  }
  // A refund of the same amount within 45 days cancels that charge (e.g. a refunded trial).
  for (const g of groups.values()) {
    for (const rf of g.refunds) {
      const i = g.charges.findIndex((c) => c.bank === rf.bank && rf.day >= c.day && rf.day - c.day <= 45);
      if (i >= 0) g.charges.splice(i, 1);
    }
  }
  return groups;
}

/** One merchant can bill several plans (Apple: iCloud, Music…), so split a merchant's charges by price. */
function priceClusters(charges: Charge[]): Charge[][] {
  const clusters: Charge[][] = [];
  for (const c of charges) {
    const hit = clusters.find((cl) => {
      const ref = cl[cl.length - 1].bank;
      return Math.abs(c.bank - ref) <= Math.max(ref * 0.1, 100);
    });
    if (hit) hit.push(c); else clusters.push([c]);
  }
  return clusters;
}

function cadenceOf(cs: Charge[]): Cadence | undefined {
  if (cs.length < 2) return undefined;
  const gaps = cs.slice(1).map((c, i) => c.day - cs[i].day).filter((d) => d >= 4); // ignore same-week duplicates
  if (!gaps.length) return undefined;
  const fit = (gap: number) => (Object.keys(BANDS) as Cadence[]).find((k) => gap >= BANDS[k].min && gap <= BANDS[k].max);
  // The latest gap reflects the current plan best when older history is irregular.
  return fit(median(gaps)) ?? fit(gaps[gaps.length - 1]);
}

function toSubscription(key: string, g: Group, cs: Charge[], cadence: Cadence, guessed: boolean, today: string): Subscription | null {
  const band = BANDS[cadence];
  const last = cs[cs.length - 1];
  const now = toDays(today);
  if (now - last.day > band.max * 1.5) return null; // stopped: probably cancelled
  const step = (d: string, n: number) => (cadence === "weekly" ? fromDays(toDays(d) + 7 * n) : addCalendarMonths(d, n * MONTHS[cadence]));
  let k = 1;
  while (toDays(step(last.date, k)) < now) k++;
  return {
    key: `${key}:${last.bank}`,
    name: g.name,
    logoUrl: g.logo,
    cadence,
    cadenceGuessed: guessed,
    amountCents: last.mine,
    monthlyCents: Math.round(last.mine * band.perMonth),
    lastDate: last.date,
    nextDate: step(last.date, k),
    count: cs.length,
    categoryId: last.categoryId,
    matchValue: g.matchValue,
  };
}

/**
 * Subscriptions = what you put in the Subscriptions category (your call is the source of truth).
 * Suggestions = other charges that repeat on a steady schedule at a steady price, which you
 * can move into the category. Uses 13 months of history, your edits, and your share after splits.
 */
export async function getSubscriptions(
  db: SupabaseClient,
  today: string,
  subscriptionsCategoryId: string | undefined,
): Promise<{ subscriptions: Subscription[]; suggestions: Subscription[] }> {
  const groups = await loadGroups(db, today);
  const subscriptions: Subscription[] = [];
  const suggestions: Subscription[] = [];
  for (const [key, g] of groups) {
    const inCategory = g.charges.filter((c) => subscriptionsCategoryId && c.categoryId === subscriptionsCategoryId);
    if (inCategory.length) {
      for (const cs of priceClusters(inCategory)) {
        const cadence = cadenceOf(cs);
        const sub = toSubscription(key, g, cs, cadence ?? "monthly", !cadence, today);
        if (sub) subscriptions.push(sub);
      }
      continue;
    }
    const sug = strictlyRecurring(key, g, today);
    if (sug) suggestions.push(sug);
  }
  const byCost = (a: Subscription, b: Subscription) => b.monthlyCents - a.monthlyCents;
  return { subscriptions: subscriptions.sort(byCost), suggestions: suggestions.sort(byCost) };
}

/** Strict test for suggestions: steady schedule and steady price, so groceries etc. don't show up. */
function strictlyRecurring(key: string, g: Group, today: string): Subscription | null {
  const cs = g.charges;
  if (cs.length < 2) return null;
  const gaps = cs.slice(1).map((c, i) => c.day - cs[i].day);
  const gap = median(gaps);
  const cadence = (Object.keys(BANDS) as Cadence[]).find((k) => gap >= BANDS[k].min && gap <= BANDS[k].max);
  if (!cadence) return null;
  const band = BANDS[cadence];
  const onSchedule = gaps.filter((d) => d >= band.min && d <= band.max).length;
  if (onSchedule < Math.max(1, Math.ceil(gaps.length * 0.75))) return null;
  const recent = cs.slice(-6).map((c) => c.bank);
  const mid = median(recent);
  const tol = cs.length === 2 ? Math.max(mid * 0.05, 100) : Math.max(mid * 0.15, 200);
  if (recent.some((c) => Math.abs(c - mid) > tol)) return null;
  if (cadence === "weekly" && cs.length < 4) return null;
  return toSubscription(key, g, cs, cadence, false, today);
}
