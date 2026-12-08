import Link from "next/link";
import { addMonths, monthLabel } from "@/lib/dates";

export function MonthPicker({ month, min, max, basePath = "/" }: { month: string; min: string; max: string; basePath?: string }) {
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const href = (m: string) => `${basePath}?month=${m}`;
  return (
    <div className="inline-flex items-center gap-1">
      {prev >= min ? <Link className="btn btn-sm btn-ghost" href={href(prev)} aria-label="Previous month">←</Link> : <span className="btn btn-sm btn-ghost opacity-30" aria-hidden>←</span>}
      <span className="text-sm font-semibold min-w-32 text-center">{monthLabel(month)}</span>
      {next <= max ? <Link className="btn btn-sm btn-ghost" href={href(next)} aria-label="Next month">→</Link> : <span className="btn btn-sm btn-ghost opacity-30" aria-hidden>→</span>}
    </div>
  );
}
