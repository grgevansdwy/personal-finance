"use client";

import { useState } from "react";
import { savePlaidKeys, removePlaidKeys } from "@/app/actions";
import { useBusy } from "@/components/useBusy";
import { useToast } from "@/components/useToast";

type Props = {
  /** Client ID of saved keys (shown masked), or null when none are saved. */
  savedClientId: string | null;
  isOwner: boolean;
  plaidEnv: "sandbox" | "production";
  redirectUri: string | null;
};

export function PlaidKeysForm({ savedClientId, isOwner, plaidEnv, redirectUri }: Props) {
  const { pending, isBusy, begin } = useBusy();
  const { toast, Toast } = useToast();
  const [open, setOpen] = useState(!savedClientId && !isOwner);
  const [clientId, setClientId] = useState(savedClientId ?? "");
  const [secret, setSecret] = useState("");
  const envName = plaidEnv === "production" ? "Production" : "Sandbox";

  const status = savedClientId ? (
    <p className="text-sm">
      Your banks use <b>your own Plaid account</b> (Client ID <span className="num">••••{savedClientId.slice(-4)}</span>, {envName}). It has its own limit of 10 bank logins.
    </p>
  ) : isOwner ? (
    <p className="text-sm">Your banks use the app&apos;s Plaid account. You don&apos;t need to add keys.</p>
  ) : (
    <div className="rounded-2xl bg-brand-soft text-ink px-4 py-3 text-sm">
      <b>Add your own Plaid keys to connect your banks.</b> Each person uses their own free Plaid account, so everyone gets their own 10 bank logins.
    </div>
  );

  return (
    <section className="card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base">Plaid account</h2>
          {status}
        </div>
        {!open && (
          <button className="btn btn-sm" onClick={() => setOpen(true)}>
            {savedClientId ? "Change keys" : isOwner ? "Use my own keys instead" : "Add keys"}
          </button>
        )}
      </div>

      {open && (
        <div className="space-y-4">
          <ol className="text-sm text-muted list-decimal pl-5 space-y-1">
            <li>Sign up at <a className="link-underline text-ink" href="https://dashboard.plaid.com/signup" target="_blank" rel="noreferrer">dashboard.plaid.com</a> (the free Trial plan is enough).</li>
            <li>In Plaid&apos;s dashboard, open <b className="text-ink">Developers → Keys</b> and copy your <b className="text-ink">Client ID</b> and <b className="text-ink">{envName} secret</b>.</li>
            {redirectUri && (
              <li>
                In <b className="text-ink">Developers → API → Allowed redirect URIs</b>, add{" "}
                <span className="num text-ink break-all select-all">{redirectUri}</span>
                <span> (needed for banks that sign in on their own website, like Chase or Bank of America).</span>
              </li>
            )}
            <li>If Plaid asks you to finish your company or app profile before going live, fill it in. A personal profile is fine.</li>
            <li>Paste the two values below. They&apos;re checked with Plaid and stored encrypted; the secret is never shown again.</li>
          </ol>
          <form
            className="grid sm:grid-cols-[1fr_1fr_auto] gap-2 items-end"
            onSubmit={(e) => {
              e.preventDefault();
              begin("save", async () => {
                const r = await savePlaidKeys({ clientId, secret });
                if (r.ok) { setSecret(""); setOpen(false); toast(r.message ?? "Saved"); }
                else toast(r.error, "error");
              });
            }}
          >
            <label className="block text-xs">
              <span className="text-muted">Client ID</span>
              <input className="input w-full mt-1 num" autoComplete="off" spellCheck={false} value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="e.g. 5f3c…" />
            </label>
            <label className="block text-xs">
              <span className="text-muted">{envName} secret</span>
              <input className="input w-full mt-1 num" type="password" autoComplete="new-password" spellCheck={false} value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Paste secret" />
            </label>
            <div className="flex gap-2">
              <button type="submit" className="btn btn-primary" disabled={pending || !clientId.trim() || !secret.trim()} aria-busy={isBusy("save")}>Check &amp; save</button>
              {(savedClientId || isOwner) && <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Cancel</button>}
            </div>
          </form>
          {savedClientId && (
            <button
              className="text-xs text-neg link-underline"
              disabled={pending}
              onClick={() =>
                confirm(isOwner ? "Remove your keys and go back to the app's Plaid account?" : "Remove your Plaid keys? You won't be able to connect banks until you add keys again.") &&
                begin("remove", async () => {
                  const r = await removePlaidKeys();
                  toast(r.ok ? r.message ?? "Removed" : r.error, r.ok ? "info" : "error");
                  if (r.ok) { setClientId(""); setOpen(!isOwner); }
                })
              }
            >
              {isBusy("remove") && <span className="spinner mr-1" />}Remove my keys
            </button>
          )}
        </div>
      )}
      <Toast />
    </section>
  );
}
