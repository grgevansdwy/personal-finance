"use client";

import { useState, useTransition } from "react";

/**
 * Tracks which control started an action, so only that button shows a spinner.
 * A key counts as busy until the transition (including the refreshed server data) settles.
 */
export function useBusy() {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<Set<string>>(new Set());
  function begin(key: string, fn: () => Promise<void>) {
    // Keys left over from finished transitions are dropped here instead of in an effect.
    setBusy((b) => (pending ? new Set(b).add(key) : new Set([key])));
    start(fn);
  }
  return { pending, isBusy: (key: string) => pending && busy.has(key), begin };
}
