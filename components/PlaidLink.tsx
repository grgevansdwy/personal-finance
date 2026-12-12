"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlaidLink, type PlaidLinkOnSuccessMetadata } from "react-plaid-link";

const STORE = "plaid_link_state";
type Stored = { token: string; mode: "create" | "update"; itemId?: string };

export function saveLinkState(s: Stored) {
  try { localStorage.setItem(STORE, JSON.stringify(s)); } catch {}
}
export function loadLinkState(): Stored | null {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "null"); } catch { return null; }
}
export function clearLinkState() {
  try { localStorage.removeItem(STORE); } catch {}
}

async function postJson(url: string, body?: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
  return data;
}

/** Opens Plaid Link for `state` as soon as it's ready. Used by the button and the OAuth return page. */
export function LinkLauncher({
  state,
  receivedRedirectUri,
  onDone,
}: {
  state: Stored;
  receivedRedirectUri?: string;
  onDone: (result: { ok: boolean; message: string }) => void;
}) {
  const onSuccess = useCallback(
    async (publicToken: string | null, meta: PlaidLinkOnSuccessMetadata) => {
      if (!publicToken) return onDone({ ok: false, message: "Plaid did not return a token" });
      try {
        if (state.mode === "create") {
          await postJson("/api/plaid/exchange", {
            publicToken,
            institution: { id: meta.institution?.institution_id ?? "unknown", name: meta.institution?.name ?? "Bank" },
          });
          onDone({ ok: true, message: `${meta.institution?.name ?? "Bank"} linked. Transactions can take a few minutes to appear.` });
        } else {
          // Update mode: the access token doesn't change; just mark active and sync.
          await postJson(`/api/plaid/items/${state.itemId}/sync?reconnected=1`);
          onDone({ ok: true, message: "Reconnected and synced." });
        }
      } catch (e) {
        onDone({ ok: false, message: e instanceof Error ? e.message : "Something went wrong" });
      } finally {
        clearLinkState();
      }
    },
    [state, onDone],
  );

  const { open, ready } = usePlaidLink({
    token: state.token,
    receivedRedirectUri,
    onSuccess,
    onExit: (err) => {
      clearLinkState();
      onDone({ ok: !err, message: err ? err.display_message || err.error_message || "Plaid Link closed with an error" : "" });
    },
  });

  useEffect(() => {
    if (ready) open();
  }, [ready, open]);

  return null;
}

export function PlaidLinkButton({
  mode,
  itemId,
  label,
  className,
  disabled,
  kind = "bank",
}: {
  mode: "create" | "update";
  /** For new links: a bank, or a brokerage/retirement account. */
  kind?: "bank" | "investment";
  itemId?: string;
  label: string;
  className?: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<Stored | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);

  async function start() {
    setBusy(true);
    setMsg(null);
    try {
      const { linkToken } = await postJson("/api/plaid/link-token", mode === "create" ? { mode, kind } : { mode, itemId });
      const s: Stored = { token: linkToken, mode, itemId };
      saveLinkState(s);
      setState(s);
    } catch (e) {
      setMsg({ ok: false, message: e instanceof Error ? e.message : "Couldn't start Plaid" });
      setBusy(false);
    }
  }

  const onDone = useCallback(
    (r: { ok: boolean; message: string }) => {
      setState(null);
      setBusy(false);
      if (r.message) setMsg(r);
      router.refresh();
    },
    [router],
  );

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button className={className ?? "btn btn-primary"} onClick={start} disabled={busy || disabled} aria-busy={busy}>
        {busy ? "Opening Plaid…" : label}
      </button>
      {msg && <span className={`text-xs ${msg.ok ? "text-pos" : "text-neg"}`}>{msg.message}</span>}
      {state && <LinkLauncher state={state} onDone={onDone} />}
    </span>
  );
}
