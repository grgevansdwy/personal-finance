"use client";

import { useState } from "react";
import { useBusy } from "@/components/useBusy";
import type { Category } from "@/lib/types";
import type { Rule } from "@/lib/sync/rules";
import { createCategory, renameCategory, mergeCategory, createRule, deleteRule } from "@/app/actions";
import { useToast } from "@/components/useToast";

const FIELD_LABEL = { merchant: "Merchant", description: "Bank description", any: "Merchant or description" } as const;
const OP_LABEL = { equals: "is", contains: "contains", starts_with: "starts with" } as const;
const KIND_LABEL = { income: "Counted (income)", expense: "Counted (spending)", transfer: "Not counted (transfer)", excluded: "Not counted" } as const;

export function CategoriesManager({ categories, rules, counts }: { categories: Category[]; rules: Rule[]; counts: Record<string, number> }) {
  const { pending, isBusy, begin } = useBusy();
  const { toast, Toast } = useToast();
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [rule, setRule] = useState({ matchField: "any" as Rule["match_field"], matchOp: "contains" as Rule["match_op"], matchValue: "", setCategoryId: "", setKind: "" });
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "—";

  const run = (key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, after?: () => void) =>
    begin(key, async () => {
      const r = await fn();
      if (!r.ok) toast(r.error ?? "Error", "error");
      else { toast(r.message ?? "Saved"); after?.(); }
    });

  return (
    <>
      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <h2 className="text-base">Categories</h2>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newName.trim()) run("add-cat", () => createCategory({ name: newName }), () => setNewName("")); }}>
            <input className="input" placeholder="New category, e.g. Coffee" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button className="btn btn-primary" disabled={pending || !newName.trim()} aria-busy={isBusy("add-cat")}>Add</button>
          </form>
        </div>
        <ul className="card divide-y divide-line">
          {categories.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-2 text-sm">
              <i className="size-2.5 rounded-sm shrink-0" style={{ background: c.color ?? "var(--p-muted)" }} />
              {editing === c.id ? (
                <form className="flex-1 flex gap-2" onSubmit={(e) => { e.preventDefault(); run(`rename:${c.id}`, () => renameCategory(c.id, editName), () => setEditing(null)); }}>
                  <input className="input h-8 flex-1" autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} />
                  <button className="btn btn-sm btn-primary" disabled={pending} aria-busy={isBusy(`rename:${c.id}`)}>Save</button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <span className="flex-1">{c.name}</span>
                  <span className="text-xs text-muted num w-16 text-right">{counts[c.id] ?? 0}</span>
                  <button className="btn btn-sm btn-ghost" onClick={() => { setEditing(c.id); setEditName(c.name); }}>Rename</button>
                  <select
                    className="input h-8 text-xs w-32"
                    value=""
                    disabled={pending}
                    aria-label={`Merge ${c.name} into`}
                    onChange={(e) => {
                      const into = e.target.value;
                      if (into && confirm(`Move everything in "${c.name}" into "${catName(into)}" and delete "${c.name}"?`)) run(`merge:${c.id}`, () => mergeCategory(c.id, into));
                    }}
                  >
                    <option value="">Merge into…</option>
                    {categories.filter((x) => x.id !== c.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                  {isBusy(`merge:${c.id}`) && <span className="spinner text-muted" aria-label="Merging" />}
                </>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-base">Rules</h2>
          <p className="text-xs text-muted mt-1">Rules run on every new transaction and fill in category and counted. Your manual edits always win. Lower priority number runs first.</p>
        </div>
        <form
          className="card p-3 flex flex-wrap items-center gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              "add-rule",
              () => createRule({
                matchField: rule.matchField,
                matchOp: rule.matchOp,
                matchValue: rule.matchValue,
                setCategoryId: rule.setCategoryId || null,
                setKind: (rule.setKind || null) as Rule["set_kind"],
              }),
              () => setRule({ ...rule, matchValue: "" }),
            );
          }}
        >
          <span>If</span>
          <select className="input h-8" value={rule.matchField} onChange={(e) => setRule({ ...rule, matchField: e.target.value as Rule["match_field"] })}>
            {Object.entries(FIELD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="input h-8" value={rule.matchOp} onChange={(e) => setRule({ ...rule, matchOp: e.target.value as Rule["match_op"] })}>
            {Object.entries(OP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input className="input h-8 w-44" placeholder="e.g. starbucks" value={rule.matchValue} onChange={(e) => setRule({ ...rule, matchValue: e.target.value })} />
          <span>then</span>
          <select className="input h-8" value={rule.setCategoryId} onChange={(e) => setRule({ ...rule, setCategoryId: e.target.value })}>
            <option value="">keep category</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="input h-8" value={rule.setKind} onChange={(e) => setRule({ ...rule, setKind: e.target.value })}>
            <option value="">keep counted</option>
            <option value="excluded">Not counted</option>
            <option value="income">Counted as income</option>
            <option value="expense">Counted as spending</option>
          </select>
          <button className="btn btn-sm btn-primary ml-auto" aria-busy={isBusy("add-rule")} disabled={pending || rule.matchValue.trim().length < 2 || (!rule.setCategoryId && !rule.setKind)}>Add rule</button>
        </form>
        <ul className="card divide-y divide-line">
          {rules.length === 0 && <li className="px-4 py-6 text-sm text-muted text-center">No rules yet.</li>}
          {rules.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-2 text-sm">
              <span className="num text-xs text-muted w-8">{r.priority}</span>
              <span className="flex-1">
                {FIELD_LABEL[r.match_field]} {OP_LABEL[r.match_op]} <b>“{r.match_value}”</b>
                <span className="text-muted"> → </span>
                {[r.set_category_id ? catName(r.set_category_id) : null, r.set_kind ? KIND_LABEL[r.set_kind] : null].filter(Boolean).join(" · ")}
              </span>
              <button className="btn btn-sm btn-ghost" disabled={pending} aria-busy={isBusy(`del-rule:${r.id}`)} onClick={() => confirm("Delete this rule?") && run(`del-rule:${r.id}`, () => deleteRule(r.id))}>Delete</button>
            </li>
          ))}
        </ul>
      </section>
      <Toast />
    </>
  );
}
