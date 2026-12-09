"use client";

import { useEffect, useState, useTransition } from "react";
import type { Category, Person, Split, Txn } from "@/lib/types";
import { isCounted } from "@/lib/types";
import { formatCents, parseDollarsToCents, splitEvenly } from "@/lib/money";
import { shortDate } from "@/lib/dates";
import {
  updateTransactions,
  createRuleFromTransaction,
  createPerson,
  saveSplits,
  deleteSplit,
} from "@/app/actions";
import { MerchantIcon } from "@/components/MerchantIcon";
import { CountedPill } from "@/components/TransactionsTable";
import { useToast } from "@/components/useToast";

type Entry = { personId: string; newName: string; amount: string };
const NEW = "__new";

export function TransactionPanel({
  txn,
  splits,
  categories,
  people,
  onClose,
}: {
  txn: Txn;
  splits: Split[];
  categories: Category[];
  people: Person[];
  onClose: () => void;
}) {
  const [pending, start] = useTransition();
  const { toast, Toast } = useToast();
  const [notes, setNotes] = useState(txn.notes ?? "");
  const bankName = txn.merchant_name ?? txn.name;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => draftFrom(txn));
  const edited = txn.user_name !== null || txn.user_date !== null || txn.user_amount_cents !== null;
  function saveDetails() {
    const name = draft.name.trim();
    const cents = parseDollarsToCents(draft.amount);
    if (!name) return toast("Name can't be empty", "error");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return toast("Pick a date", "error");
    if (!txn.pending && (cents === null || cents === 0)) return toast("Enter an amount like 12.34", "error");
    const signed = draft.direction === "out" ? -(cents ?? 0) : (cents ?? 0);
    const input: Parameters<typeof updateTransactions>[0] = { ids: [txn.id] };
    if (name !== txn.display_name) input.name = name === bankName ? null : name;
    if (draft.date !== txn.txn_date) input.date = draft.date === txn.bank_txn_date ? null : draft.date;
    if (!txn.pending && signed !== txn.amount_cents) input.amountCents = signed === txn.bank_amount_cents ? null : signed;
    if (Object.keys(input).length === 1) return setEditing(false);
    run(() => updateTransactions(input), () => setEditing(false));
  }
  const requested = splits.filter((s) => s.status === "requested");
  const open = splits.filter((s) => s.status === "open");
  const [entries, setEntries] = useState<Entry[]>(
    open.length
      ? open.map((s) => ({ personId: s.person_id, newName: "", amount: (s.amount_cents / 100).toFixed(2) }))
      : [],
  );
  const personName = (id: string) => people.find((p) => p.id === id)?.name ?? "?";
  const total = Math.abs(txn.amount_cents);
  const requestedTotal = requested.reduce((a, s) => a + s.amount_cents, 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function run(fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, after?: () => void) {
    start(async () => {
      const r = await fn();
      if (!r.ok) toast(r.error ?? "Something went wrong", "error");
      else {
        toast(r.message ?? "Saved");
        after?.();
      }
    });
  }

  function evenSplit() {
    const n = entries.length + 1; // + me
    const parts = splitEvenly(total - requestedTotal, n);
    setEntries((es) => es.map((e, i) => ({ ...e, amount: (parts[i] / 100).toFixed(2) })));
  }

  function saveSplitEntries() {
    start(async () => {
      const resolved: { personId: string; amountCents: number }[] = [];
      for (const e of entries) {
        const cents = parseDollarsToCents(e.amount);
        if (!cents) return toast("Every row needs an amount", "error");
        let personId = e.personId;
        if (!personId) return toast("Pick who owes you for every row", "error");
        if (personId === NEW) {
          if (!e.newName.trim()) return toast("Pick or type a name for every row", "error");
          const r = await createPerson(e.newName);
          if (!r.ok || !r.id) return toast(r.ok ? "Couldn't add person" : r.error, "error");
          personId = r.id;
        }
        resolved.push({ personId, amountCents: cents });
      }
      if (resolved.length === 0) {
        // Remove all open splits
        for (const s of open) await deleteSplit(s.id);
        return toast("Split removed");
      }
      const r = await saveSplits({ transactionId: txn.id, splits: resolved });
      if (!r.ok) return toast(r.error, "error");
      setEntries(resolved.map((x) => ({ personId: x.personId, newName: "", amount: (x.amountCents / 100).toFixed(2) })));
      toast("Split saved. It's on your Owed to me list.");
    });
  }

  const myShare = total - requestedTotal - entries.reduce((a, e) => a + (parseDollarsToCents(e.amount) ?? 0), 0);

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label="Transaction details">
      <button className="absolute inset-0 bg-black/25" aria-label="Close" onClick={onClose} />
      <aside className="relative w-full max-w-md h-full overflow-y-auto bg-surface border-l border-line shadow-xl p-5 space-y-5">
        <div className="flex items-start gap-3">
          <MerchantIcon name={txn.display_name} logoUrl={txn.logo_url} size={40} />
          <div className="flex-1 min-w-0">
            <h2 className="text-lg leading-tight break-words">{txn.display_name}</h2>
            <p className="text-xs text-muted">
              {shortDate(txn.txn_date)} · {txn.account_name}{txn.account_mask ? ` ••${txn.account_mask}` : ""} · {txn.institution_name}
            </p>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="flex items-end justify-between">
          <div>
            {txn.split_cents > 0 ? (
              <>
                <p className="num text-2xl" title="Your share after the split">{formatCents(txn.my_amount_cents, { sign: true })}</p>
                <p className="text-xs text-muted">Your share · {formatCents(Math.abs(txn.amount_cents))} total charged</p>
              </>
            ) : (
              <p className="num text-2xl">{formatCents(txn.amount_cents, { sign: true })}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {txn.pending && <span className="badge badge-warn">Pending</span>}
            <CountedPill kind={txn.kind} disabled={pending} onClick={() => run(() => updateTransactions({ ids: [txn.id], counted: !isCounted(txn.kind) }))} />
          </div>
        </div>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="label">Details</span>
            {!editing ? (
              <button className="btn btn-sm" disabled={pending} onClick={() => { setDraft(draftFrom(txn)); setEditing(true); }}>✎ Edit</button>
            ) : (
              <button className="btn btn-sm btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
            )}
          </div>
          {editing ? (
            <form
              className="space-y-2"
              onSubmit={(e) => { e.preventDefault(); saveDetails(); }}
            >
              <label className="block text-xs">
                <span className="text-muted">Name</span>
                <input className="input w-full mt-0.5" maxLength={120} value={draft.name} autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs">
                  <span className="text-muted">Date</span>
                  <input type="date" className="input w-full mt-0.5" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
                </label>
                <label className="block text-xs">
                  <span className="text-muted">Amount</span>
                  <span className="flex gap-1 mt-0.5">
                    <select
                      className="input w-[5.5rem]"
                      aria-label="Direction"
                      value={draft.direction}
                      disabled={txn.pending}
                      onChange={(e) => setDraft({ ...draft, direction: e.target.value as "out" | "in" })}
                    >
                      <option value="out">Out −</option>
                      <option value="in">In +</option>
                    </select>
                    <input
                      className="input flex-1 min-w-0 num text-right"
                      inputMode="decimal"
                      value={draft.amount}
                      disabled={txn.pending}
                      onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                    />
                  </span>
                </label>
              </div>
              {txn.pending && <p className="text-xs text-muted">The amount can change at the bank, so you can edit it once it posts.</p>}
              <div className="flex justify-end">
                <button type="submit" className="btn btn-sm btn-primary" disabled={pending}>Save</button>
              </div>
            </form>
          ) : (
            <dl className="text-xs grid grid-cols-[7.5rem_1fr] gap-y-1.5">
              <dt className="text-muted">Bank description</dt>
              <dd className="num break-all">{txn.original_description ?? txn.name}</dd>
              {edited && (
                <>
                  <dt className="text-muted">Bank said</dt>
                  <dd>
                    <span className="num">{formatCents(txn.bank_amount_cents, { sign: true })}</span> on {shortDate(txn.bank_txn_date)}
                    {txn.user_name && <> · “{bankName}”</>}
                    <button
                      className="ml-2 underline text-muted"
                      disabled={pending}
                      onClick={() => run(() => updateTransactions({
                        ids: [txn.id],
                        name: null,
                        date: null,
                        ...(txn.user_amount_cents !== null ? { amountCents: null } : {}),
                      }))}
                    >
                      Reset to bank values
                    </button>
                  </dd>
                </>
              )}
              {txn.pfc_detailed && (<><dt className="text-muted">Plaid category</dt><dd>{txn.pfc_detailed.replaceAll("_", " ").toLowerCase()}</dd></>)}
              <dt className="text-muted">Reviewed</dt>
              <dd>{txn.reviewed_at ? "Yes" : "Not yet"}</dd>
            </dl>
          )}
        </section>

        <section className="space-y-2">
          <label className="block">
            <span className="label">Category</span>
            <select
              className="input w-full mt-1"
              value={txn.category_id ?? ""}
              disabled={pending}
              onChange={(e) => run(() => updateTransactions({ ids: [txn.id], categoryId: e.target.value || null }))}
            >
              <option value="">—</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button
            className="btn btn-sm w-full"
            disabled={pending}
            onClick={() => run(() => createRuleFromTransaction(txn.id))}
            title={`Future transactions from “${bankName}” get this category (and 'not counted' if it's not counted).`}
          >
            <span className="min-w-0 truncate">Apply to future from “{bankName}”</span>
          </button>
        </section>

        <section>
          <label className="block">
            <span className="label">Notes</span>
            <textarea
              className="input w-full mt-1 h-20 py-2"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => notes !== (txn.notes ?? "") && run(() => updateTransactions({ ids: [txn.id], notes }))}
            />
          </label>
        </section>

        {txn.amount_cents < 0 && txn.pending && (
          <p className="text-xs text-muted">Pending: the amount can still change, so splitting and marking done unlock once it posts.</p>
        )}
        {txn.amount_cents < 0 && !txn.pending && (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="label">Split · who owes me</span>
              {entries.length > 0 && <button className="text-xs link-underline text-accent" onClick={evenSplit}>Split evenly incl. me</button>}
            </div>
            {requested.map((s) => (
              <div key={s.id} className="flex items-center justify-between text-sm px-2 py-1.5 bg-surface-2 rounded-sm">
                <span>{personName(s.person_id)}</span>
                <span className="flex items-center gap-2"><span className="badge">Requested</span><span className="num">{formatCents(s.amount_cents)}</span></span>
              </div>
            ))}
            {entries.map((e, i) => (
              <div key={i} className="flex items-center gap-2">
                <select
                  className="input flex-1 min-w-0"
                  aria-label="Person"
                  value={e.personId}
                  onChange={(ev) => setEntries((es) => es.map((x, j) => (j === i ? { ...x, personId: ev.target.value } : x)))}
                >
                  <option value="" disabled>Who?</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  <option value={NEW}>+ New person…</option>
                </select>
                {e.personId === NEW && (
                  <input
                    className="input flex-1 min-w-0"
                    placeholder="Name"
                    autoFocus
                    value={e.newName}
                    onChange={(ev) => setEntries((es) => es.map((x, j) => (j === i ? { ...x, newName: ev.target.value } : x)))}
                  />
                )}
                <input
                  className="input w-24 num text-right"
                  inputMode="decimal"
                  aria-label="Amount they owe"
                  placeholder="0.00"
                  value={e.amount}
                  onChange={(ev) => setEntries((es) => es.map((x, j) => (j === i ? { ...x, amount: ev.target.value } : x)))}
                />
                <button className="btn btn-sm btn-ghost" aria-label="Remove" onClick={() => setEntries((es) => es.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <div className="flex items-center justify-between">
              <button className="btn btn-sm" onClick={() => setEntries((es) => [...es, { personId: people.length ? "" : NEW, newName: "", amount: "" }])}>+ Add person</button>
              {(entries.length > 0 || open.length > 0) && (
                <button className="btn btn-sm btn-primary" disabled={pending || myShare < 0} onClick={saveSplitEntries}>Save split</button>
              )}
            </div>
            {(entries.length > 0 || requested.length > 0) && (
              <p className={`text-xs ${myShare < 0 ? "text-neg" : "text-muted"}`}>
                {myShare < 0 ? "Friends' shares are more than the total." : <>Your share: <span className="num">{formatCents(myShare)}</span> of {formatCents(total)}</>}
              </p>
            )}
          </section>
        )}

        <div className="pt-2 border-t border-line flex justify-end">
          {txn.pending ? (
            <button className="btn" disabled title="You can review it once it posts">Waiting to post</button>
          ) : txn.reviewed_at === null ? (
            <button className="btn btn-primary" disabled={pending} onClick={() => run(() => updateTransactions({ ids: [txn.id], reviewed: true }), onClose)}>Done reviewing</button>
          ) : (
            <button className="btn btn-sm btn-ghost" disabled={pending} onClick={() => run(() => updateTransactions({ ids: [txn.id], reviewed: false }))}>Send back to review</button>
          )}
        </div>
        <Toast />
      </aside>
    </div>
  );
}

function draftFrom(txn: Txn) {
  return {
    name: txn.display_name,
    date: txn.txn_date,
    amount: (Math.abs(txn.amount_cents) / 100).toFixed(2),
    direction: (txn.amount_cents < 0 ? "out" : "in") as "out" | "in",
  };
}
