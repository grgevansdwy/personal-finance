import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getAccounts, getCategories, getPeople, getSettings, TXN_COLUMNS, countToReview } from "@/lib/queries";
import { isDate, isMonth, monthRange } from "@/lib/dates";
import type { Split, Txn } from "@/lib/types";
import { TransactionsTable } from "@/components/TransactionsTable";
import { TransactionFilters } from "@/components/TransactionFilters";

export const metadata = { title: "Transactions · Finance" };

const PAGE = 100;

function decodeCursor(c: string | undefined): { d: string; id: string } | null {
  if (!c) return null;
  try {
    const [d, id] = Buffer.from(c, "base64url").toString("utf8").split("|");
    if (isDate(d) && /^[0-9a-f-]{36}$/.test(id)) return { d, id };
  } catch {}
  return null;
}
const encodeCursor = (t: Pick<Txn, "txn_date" | "id">) => Buffer.from(`${t.txn_date}|${t.id}`).toString("base64url");

function str(v: string | string[] | undefined) {
  return typeof v === "string" ? v : undefined;
}

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  const { supabase } = await requireUser();
  const sp = await searchParams;
  const tabParam = str(sp.tab);
  // Default is the review inbox; finished ones move to Reviewed.
  const tab: "review" | "reviewed" | "all" = tabParam === "all" || tabParam === "reviewed" ? tabParam : "review";
  const month = str(sp.month);
  const from = str(sp.from);
  const to = str(sp.to);
  const account = str(sp.account);
  const category = str(sp.category);
  const counted = str(sp.counted);
  const q = (str(sp.q) ?? "").replace(/[,()%*\\]/g, " ").trim().slice(0, 80);
  const cursor = decodeCursor(str(sp.cursor));

  let query = supabase.from("v_transactions").select(TXN_COLUMNS);
  if (tab === "review") query = query.is("reviewed_at", null);
  if (tab === "reviewed") query = query.not("reviewed_at", "is", null);
  if (isMonth(month)) {
    const r = monthRange(month);
    query = query.gte("txn_date", r.from).lte("txn_date", r.to);
  } else {
    if (isDate(from)) query = query.gte("txn_date", from);
    if (isDate(to)) query = query.lte("txn_date", to);
  }
  if (account && /^[0-9a-f-]{36}$/.test(account)) query = query.eq("account_id", account);
  if (category === "none") query = query.is("category_id", null);
  else if (category && /^[0-9a-f-]{36}$/.test(category)) query = query.eq("category_id", category);
  if (counted === "counted") query = query.in("kind", ["income", "expense"]);
  if (counted === "not") query = query.in("kind", ["transfer", "excluded"]);
  if (q) query = query.or(`user_name.ilike.%${q}%,name.ilike.%${q}%,merchant_name.ilike.%${q}%,original_description.ilike.%${q}%`);
  if (cursor) query = query.or(`txn_date.lt.${cursor.d},and(txn_date.eq.${cursor.d},id.lt.${cursor.id})`);
  query = query.order("txn_date", { ascending: false }).order("id", { ascending: false }).limit(PAGE + 1);

  const [{ data, error }, categories, accounts, people, settings, reviewCount] = await Promise.all([
    query,
    getCategories(supabase),
    getAccounts(supabase),
    getPeople(supabase),
    getSettings(supabase),
    countToReview(supabase),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Txn[];
  const hasMore = rows.length > PAGE;
  const items = rows.slice(0, PAGE);

  const ids = items.map((t) => t.id);
  const { data: splitRows } = ids.length
    ? await supabase.from("splits").select("id, transaction_id, person_id, amount_cents, status, requested_at, note, created_at").in("transaction_id", ids)
    : { data: [] as Split[] };

  const base = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "cursor") base.set(k, v);
  const tabHref = (t: string) => {
    const p = new URLSearchParams(base);
    p.set("tab", t);
    return `/transactions${p.size ? `?${p}` : ""}`;
  };
  const nextHref = hasMore ? (() => { const p = new URLSearchParams(base); p.set("cursor", encodeCursor(items[items.length - 1])); return `/transactions?${p}`; })() : null;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl sm:text-4xl">Transactions</h1>
          <p className="text-xs text-muted mt-1">Showing from {settings.start_date}. Change it in Connections.</p>
        </div>
        <div className="inline-flex rounded-full bg-surface border border-line p-1">
          {[{ k: "review", label: `To review (${reviewCount})` }, { k: "reviewed", label: "Reviewed" }, { k: "all", label: "All" }].map((t) => (
            <Link key={t.k} href={tabHref(t.k)} className={`px-4 h-9 rounded-full inline-flex items-center text-sm transition-colors ${tab === t.k ? "bg-accent text-accent-ink font-medium" : "text-muted hover:text-ink"}`}>
              {t.label}
            </Link>
          ))}
        </div>
      </header>

      <TransactionFilters
        accounts={accounts.map((a) => ({ id: a.id, label: `${a.name}${a.mask ? ` ••${a.mask}` : ""}` }))}
        categories={categories}
        values={{ month: month ?? "", from: from ?? "", to: to ?? "", account: account ?? "", category: category ?? "", counted: counted ?? "", q }}
      />

      <TransactionsTable
        key={`${tab}|${base.toString()}|${cursor?.id ?? ""}`}
        rows={items}
        splits={(splitRows ?? []) as Split[]}
        categories={categories}
        people={people}
        tab={tab}
      />

      <div className="flex justify-between items-center text-sm">
        <span className="text-muted">{items.length === 0 ? "" : `${items.length} shown`}</span>
        <div className="flex gap-2">
          {cursor && <Link className="btn btn-sm" href={`/transactions${base.size ? `?${base}` : ""}`}>Back to newest</Link>}
          {nextHref && <Link className="btn btn-sm" href={nextHref}>Older →</Link>}
        </div>
      </div>
    </div>
  );
}
