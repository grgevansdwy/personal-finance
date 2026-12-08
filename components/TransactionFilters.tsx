"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { Category } from "@/lib/types";

type Values = { month: string; from: string; to: string; account: string; category: string; counted: string; q: string };

export function TransactionFilters({
  accounts,
  categories,
  values,
}: {
  accounts: { id: string; label: string }[];
  categories: Category[];
  values: Values;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(values.q);

  function set(patch: Partial<Values>) {
    const p = new URLSearchParams(params.toString());
    p.delete("cursor");
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v); else p.delete(k);
    }
    if (patch.from !== undefined || patch.to !== undefined) p.delete("month");
    if (patch.month) { p.delete("from"); p.delete("to"); }
    router.push(`/transactions${p.size ? `?${p}` : ""}`);
  }

  const anyFilter = Object.entries(values).some(([, v]) => v);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form onSubmit={(e) => { e.preventDefault(); set({ q }); }} className="flex-1 min-w-48 max-w-sm">
        <input className="input w-full" type="search" placeholder="Search merchant or description" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <input className="input" type="month" aria-label="Month" value={values.month} onChange={(e) => set({ month: e.target.value })} />
      <select className="input" aria-label="Account" value={values.account} onChange={(e) => set({ account: e.target.value })}>
        <option value="">All accounts</option>
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
      <select className="input" aria-label="Category" value={values.category} onChange={(e) => set({ category: e.target.value })}>
        <option value="">All categories</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        <option value="none">No category</option>
      </select>
      <select className="input" aria-label="Counted" value={values.counted} onChange={(e) => set({ counted: e.target.value })}>
        <option value="">Counted + not counted</option>
        <option value="counted">Counted only</option>
        <option value="not">Not counted only</option>
      </select>
      {anyFilter && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setQ(""); router.push(params.get("tab") ? `/transactions?tab=${params.get("tab")}` : "/transactions"); }}>
          Clear filters
        </button>
      )}
    </div>
  );
}
