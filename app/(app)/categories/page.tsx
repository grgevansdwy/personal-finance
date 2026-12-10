import { requireUser } from "@/lib/auth";
import { getCategories } from "@/lib/queries";
import { CategoriesManager } from "@/components/CategoriesManager";
import type { Rule } from "@/lib/sync/rules";

export const metadata = { title: "Categories & rules · Finance" };

export default async function CategoriesPage() {
  const { supabase } = await requireUser();
  const [categories, rules, counts] = await Promise.all([
    getCategories(supabase),
    supabase.from("category_rules").select("*").order("priority").order("created_at").then((r) => (r.data ?? []) as Rule[]),
    supabase.from("v_transactions").select("category_id").then((r) => {
      const m: Record<string, number> = {};
      for (const row of r.data ?? []) if (row.category_id) m[row.category_id] = (m[row.category_id] ?? 0) + 1;
      return m;
    }),
  ]);
  return (
    <div className="space-y-8 max-w-4xl">
      <h1 className="text-3xl sm:text-4xl">Categories & rules</h1>
      <CategoriesManager categories={categories} rules={rules} counts={counts} />
    </div>
  );
}
