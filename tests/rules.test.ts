import { describe, expect, it } from "vitest";
import { applyRules, ruleMatches, type Rule } from "@/lib/sync/rules";

const r = (p: Partial<Rule>): Rule => ({ id: "x", priority: 100, match_field: "any", match_op: "contains", match_value: "abc", set_category_id: null, set_kind: null, ...p });
const t = { name: "SQ *BLUE BOTTLE", merchant_name: "Blue Bottle Coffee", original_description: "SQ *BLUE BOTTLE 123 SF" };

describe("rules", () => {
  it("matches fields case-insensitively", () => {
    expect(ruleMatches(r({ match_field: "merchant", match_op: "equals", match_value: "blue bottle coffee" }), t)).toBe(true);
    expect(ruleMatches(r({ match_field: "merchant", match_op: "starts_with", match_value: "blue" }), t)).toBe(true);
    expect(ruleMatches(r({ match_field: "description", match_op: "contains", match_value: "123 sf" }), t)).toBe(true);
    expect(ruleMatches(r({ match_field: "merchant", match_op: "contains", match_value: "123 sf" }), t)).toBe(false);
  });
  it("lower priority wins; category and kind resolved independently", () => {
    const out = applyRules([
      r({ priority: 50, match_value: "blue", set_kind: "excluded" }),
      r({ priority: 10, match_value: "bottle", set_category_id: "coffee" }),
      r({ priority: 60, match_value: "blue", set_category_id: "other", set_kind: "expense" }),
    ], t);
    expect(out).toEqual({ categoryId: "coffee", kind: "excluded" });
  });
  it("no match = nothing", () => {
    expect(applyRules([r({ match_value: "zzz", set_kind: "excluded" })], t)).toEqual({});
  });
});
