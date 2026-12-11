"use client";

import { useState } from "react";
import { useBusy } from "@/components/useBusy";
import { useRouter } from "next/navigation";
import type { AccountRow, ItemRow } from "@/lib/queries";
import { formatCents } from "@/lib/money";
import { PlaidLinkButton } from "@/components/PlaidLink";
import { disconnectItem, setAccountHidden } from "@/app/actions";
import { useToast } from "@/components/useToast";

const LIMIT = 10; // keep in sync with BANK_LOGIN_LIMIT in lib/plaid/limits.ts

const STATUS: Record<string, { label: string; cls: string }> = {
  active: { label: "Connected", cls: "badge-accent" },
  login_required: { label: "Sign in again", cls: "badge-warn" },
  expiring: { label: "Expiring soon", cls: "badge-warn" },
  revoked: { label: "Access revoked", cls: "badge-warn" },
  error: { label: "Error", cls: "badge-warn" },
  disconnected: { label: "Disconnected", cls: "" },
};


export function ConnectionsPanel({ items, accounts, plaidEnv, usedTotal, canLink }: { items: ItemRow[]; accounts: AccountRow[]; plaidEnv: "sandbox" | "production"; usedTotal: number | null; canLink: boolean }) {
  const router = useRouter();
  const { pending, isBusy, begin } = useBusy();
  const [syncing, setSyncing] = useState<string | null>(null);
  const { toast, Toast } = useToast();
  const used = usedTotal ?? 0;
  const countKnown = usedTotal != null;
  const mine = items.filter((i) => !i.institution_id.startsWith("ins_109508")).length;

  async function post(url: string, body?: unknown) {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message ?? `Failed (${res.status})`);
    return data;
  }

  async function refresh(id: string) {
    setSyncing(id);
    try {
      const r = await post(`/api/plaid/items/${id}/sync?refresh=1`);
      toast(r.skipped ? "A sync is already running" : `Synced: ${r.added ?? 0} new, ${r.modified ?? 0} changed, ${r.removed ?? 0} removed`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Sync failed", "error");
    } finally {
      setSyncing(null);
      router.refresh();
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base">Banks</h2>
          <p className="text-xs text-muted mt-1">
            {plaidEnv === "production"
              ? <>Bank logins used: <b className="num">{countKnown ? used : "—"} / {LIMIT}</b>{countKnown && used !== mine ? <> (includes attempts that were removed, and anyone else using the same Plaid account)</> : null}. Plaid&apos;s free plan never gives a slot back, even after disconnecting.</>
              : <>Plaid <b>Sandbox</b> (test data). Real banks appear once production is switched on.</>}
          </p>
        </div>
        <div className="flex items-start gap-2">
          {plaidEnv === "sandbox" && canLink && (
            <button
              className="btn"
              disabled={pending}
              aria-busy={isBusy("sandbox")}
              onClick={() => begin("sandbox", async () => {
                try { await post("/api/plaid/sandbox", { action: "create" }); toast("Sandbox test bank added. Transactions load in the background; press Refresh now in a minute."); } catch (e) { toast(e instanceof Error ? e.message : "Failed", "error"); }
                router.refresh();
              })}
            >
              Add Sandbox test bank
            </button>
          )}
          {canLink ? (
            <PlaidLinkButton mode="create" label="Link a bank" disabled={plaidEnv === "production" && used >= LIMIT} />
          ) : (
            <button className="btn btn-primary" disabled title="Add your Plaid keys above first">Link a bank</button>
          )}
        </div>
      </div>

      {items.length === 0 && <p className="card p-6 text-sm text-muted text-center">No banks linked yet.</p>}

      {items.map((item) => {
        const st = STATUS[item.status] ?? STATUS.error;
        const accts = accounts.filter((a) => a.item_id === item.id);
        const needsLogin = item.status === "login_required" || item.status === "expiring" || item.status === "error";
        const hasCards = accts.some((a) => a.type === "credit");
        const needsCardConsent = hasCards && !needsLogin && item.liabilities_status === "needs_consent";
        return (
          <div key={item.id} className="card">
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line">
              <div className="flex-1 min-w-0">
                <p className="font-semibold flex items-center gap-2">{item.institution_name} <span className={`badge ${st.cls}`}>{st.label}</span></p>
                <p className="text-xs text-muted">
                  {item.last_synced_at ? `Last synced ${new Date(item.last_synced_at).toLocaleString()}` : "Not synced yet"}
                  {item.last_error && item.status !== "active" ? ` · ${item.last_error}` : ""}
                </p>
                {needsCardConsent && <p className="text-xs text-brand mt-0.5">Reconnect to show card due dates and statements</p>}
                {hasCards && item.liabilities_status === "not_enabled" && <p className="text-xs text-muted mt-0.5">Card due dates need Liabilities turned on in your Plaid dashboard</p>}
              </div>
              {(item.status === "disconnected" || item.status === "revoked") && canLink && (
                <div className="flex flex-col items-end gap-1">
                  <PlaidLinkButton mode="create" label={`Link ${item.institution_name} again`} disabled={plaidEnv === "production" && used >= LIMIT} />
                  <span className="text-[11px] text-muted">Pick {item.institution_name} in Plaid. Keeps your history · uses 1 bank login</span>
                </div>
              )}
              {item.status !== "disconnected" && item.status !== "revoked" && (
                <div className="flex flex-wrap gap-2">
                  {(needsLogin || needsCardConsent) && <PlaidLinkButton mode="update" itemId={item.id} label="Reconnect" />}
                  <button className="btn btn-sm" disabled={syncing === item.id} aria-busy={syncing === item.id} onClick={() => refresh(item.id)}>{syncing === item.id ? "Syncing…" : "Refresh now"}</button>
                  {plaidEnv === "sandbox" && (
                    <>
                      <button className="btn btn-sm btn-ghost" disabled={pending} aria-busy={isBusy(`hook:${item.id}`)} onClick={() => begin(`hook:${item.id}`, async () => { try { await post("/api/plaid/sandbox", { action: "fire_webhook", itemId: item.id }); toast("Webhook fired"); } catch (e) { toast(e instanceof Error ? e.message : "Failed", "error"); } })}>Test webhook</button>
                      <button className="btn btn-sm btn-ghost" disabled={pending} aria-busy={isBusy(`reset:${item.id}`)} onClick={() => begin(`reset:${item.id}`, async () => { try { await post("/api/plaid/sandbox", { action: "reset_login", itemId: item.id }); toast("Simulated: bank needs sign-in"); } catch (e) { toast(e instanceof Error ? e.message : "Failed", "error"); } router.refresh(); })}>Simulate sign-in needed</button>
                    </>
                  )}
                  <button
                    className="btn btn-sm btn-ghost text-neg"
                    disabled={pending}
                    aria-busy={isBusy(`disc:${item.id}`)}
                    onClick={() => {
                      if (confirm(`Disconnect ${item.institution_name}?\n\nThis permanently ends the connection. History is kept, but new transactions stop, and getting it back means linking again, which uses another of your ${LIMIT} bank logins.\n\nIf the bank only needs you to sign in again, use Reconnect instead.`)) {
                        begin(`disc:${item.id}`, async () => { const r = await disconnectItem(item.id); toast(r.ok ? r.message ?? "Disconnected" : r.error, r.ok ? "info" : "error"); });
                      }
                    }}
                  >
                    Disconnect
                  </button>
                </div>
              )}
            </div>
            <ul className="divide-y divide-line">
              {accts.map((a) => (
                <li key={a.id} className={`flex items-center gap-3 px-4 py-2 text-sm ${a.is_hidden ? "text-muted" : ""}`}>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate">{a.name}{a.mask ? ` ••${a.mask}` : ""}</span>
                    <span className="block text-xs text-muted">{a.subtype ?? a.type}</span>
                  </span>
                  <span className="num text-right">
                    {a.current_balance_cents === null ? "—" : formatCents(a.type === "credit" || a.type === "loan" ? -a.current_balance_cents : a.current_balance_cents)}
                    {a.available_balance_cents !== null && a.type === "depository" && (
                      <span className="block text-xs text-muted">{formatCents(a.available_balance_cents)} available</span>
                    )}
                  </span>
                  <label className="flex items-center gap-1.5 text-xs text-muted w-20 justify-end">
                    {isBusy(`hide:${a.id}`) ? <span className="spinner" aria-label="Saving" /> : <input type="checkbox" checked={!a.is_hidden} disabled={pending} onChange={(e) => { const on = e.target.checked; begin(`hide:${a.id}`, async () => { await setAccountHidden(a.id, !on); }); }} />}
                    Include
                  </label>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <Toast />
    </section>
  );
}
