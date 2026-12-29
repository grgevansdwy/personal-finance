"use client";

import { useEffect, useRef, useState } from "react";

/** A short code that copies itself when clicked. */
export function CopyCode({ code, label }: { code: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function copy() {
    let ok = true;
    try { await navigator.clipboard.writeText(code); } catch { ok = false; }
    setState(ok ? "copied" : "failed");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 1500);
  }

  return (
    <button type="button" onClick={copy} className="badge cursor-pointer hover:text-ink select-text" title="Copy" aria-label={`Copy ${label} ${code}`}>
      <span className="num font-semibold tracking-wider text-ink">{code}</span>
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Select to copy" : "Copy"}</span>
    </button>
  );
}
