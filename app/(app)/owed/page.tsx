import { requireUser } from "@/lib/auth";
import { getSplits, getTxnsByIds } from "@/lib/queries";
import { OwedList } from "@/components/OwedList";

export const metadata = { title: "Owed to me · Finance" };

export default async function OwedPage() {
  const { supabase } = await requireUser();
  const [open, requested] = await Promise.all([getSplits(supabase, "open"), getSplits(supabase, "requested")]);
  const recent = requested.slice(-50).reverse();
  const txns = await getTxnsByIds(supabase, [...new Set([...open, ...recent].map((s) => s.transaction_id).filter((x): x is string => !!x))]);
  const ser = (s: (typeof open)[number]) => ({ ...s, txn: s.transaction_id ? txns.get(s.transaction_id) ?? null : null });

  return (
    <div className="space-y-6 max-w-3xl">
      <header>
        <h1 className="text-3xl sm:text-4xl">Owed to me</h1>
        <p className="text-sm text-muted mt-1">
          Copy the person&apos;s code into the Zelle message, send the request, then click <b>Requested</b>. They get a new code once everything is requested. Incoming Zelle is never counted as income.
        </p>
      </header>
      <OwedList open={open.map(ser)} requested={recent.map(ser)} />
    </div>
  );
}
