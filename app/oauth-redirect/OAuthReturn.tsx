"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LinkLauncher, loadLinkState } from "@/components/PlaidLink";

export function OAuthReturn() {
  const router = useRouter();
  const [state, setState] = useState<ReturnType<typeof loadLinkState>>(null);
  const [uri, setUri] = useState<string>();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    // Read browser-only state after mount.
    const s = loadLinkState();
    queueMicrotask(() => {
      if (!s) setMissing(true);
      setState(s);
      setUri(window.location.href);
    });
  }, []);

  const onDone = useCallback(
    (r: { ok: boolean; message: string }) => {
      setResult(r);
      if (r.ok) setTimeout(() => router.replace("/settings"), 1500);
    },
    [router],
  );

  if (missing) {
    return (
      <div className="text-center space-y-3">
        <p>This bank connection session expired. Please start again.</p>
        <Link className="btn btn-primary" href="/settings">Back to Settings</Link>
      </div>
    );
  }
  return (
    <div className="text-center space-y-3">
      <p className="text-muted">{result ? result.message || "Closed." : "Finishing your bank connection…"}</p>
      {result && <Link className="btn" href="/settings">Back to Settings</Link>}
      {state && uri && !result && <LinkLauncher state={state} receivedRedirectUri={uri} onDone={onDone} />}
    </div>
  );
}
