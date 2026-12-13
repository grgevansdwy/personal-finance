"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type T = { text: string; tone: "info" | "error" } | null;

export function useToast() {
  const [msg, setMsg] = useState<T>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((text: string, tone: "info" | "error" = "info") => {
    setMsg({ text, tone });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), tone === "error" ? 6000 : 3000);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const Toast = useCallback(
    () =>
      msg ? (
        <div role="status" className={`fixed bottom-20 left-4 sm:left-auto sm:bottom-4 right-4 z-50 card px-4 py-2.5 text-sm shadow-md max-w-sm ${msg.tone === "error" ? "text-neg" : ""}`}>
          {msg.text}
        </div>
      ) : null,
    [msg],
  );
  return { toast, Toast };
}
