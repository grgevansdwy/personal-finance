export type Kind = "income" | "expense" | "transfer" | "excluded";

export type Rule = {
  id: string;
  priority: number;
  match_field: "merchant" | "description" | "any";
  match_op: "equals" | "contains" | "starts_with";
  match_value: string;
  set_category_id: string | null;
  set_kind: Kind | null;
};

export type Matchable = {
  name: string;
  merchant_name: string | null;
  original_description: string | null;
};

function fieldTexts(t: Matchable, field: Rule["match_field"]): string[] {
  const merchant = (t.merchant_name ?? "").toLowerCase();
  const desc = [t.name, t.original_description ?? ""].map((s) => s.toLowerCase());
  if (field === "merchant") return [merchant];
  if (field === "description") return desc;
  return [merchant, ...desc];
}

export function ruleMatches(rule: Rule, t: Matchable): boolean {
  const v = rule.match_value.trim().toLowerCase();
  if (!v) return false;
  return fieldTexts(t, rule.match_field).some((s) => {
    if (!s) return false;
    if (rule.match_op === "equals") return s === v;
    if (rule.match_op === "starts_with") return s.startsWith(v);
    return s.includes(v);
  });
}

/** First matching rule (by priority) decides category; first that sets a kind decides kind. */
export function applyRules(rules: Rule[], t: Matchable): { categoryId?: string; kind?: Kind } {
  const out: { categoryId?: string; kind?: Kind } = {};
  for (const r of [...rules].sort((a, b) => a.priority - b.priority)) {
    if (!ruleMatches(r, t)) continue;
    if (out.categoryId === undefined && r.set_category_id) out.categoryId = r.set_category_id;
    if (out.kind === undefined && r.set_kind) out.kind = r.set_kind;
    if (out.categoryId !== undefined && out.kind !== undefined) break;
  }
  return out;
}
