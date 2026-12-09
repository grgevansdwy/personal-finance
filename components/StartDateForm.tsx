"use client";

import { useState, useTransition } from "react";
import { saveStartDate } from "@/app/actions";

export function StartDateForm({ value }: { value: string }) {
  const [v, setV] = useState(value);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveStartDate(v);
          setMsg(r.ok ? "Saved" : r.error);
        });
      }}
    >
      <input className="input" type="date" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn" disabled={pending || v === value} aria-busy={pending}>Save</button>
      {msg && <span className="text-xs text-muted">{msg}</span>}
    </form>
  );
}
