/** Shown instantly while a page's data loads, so navigation never feels stuck. */
export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <p className="flex items-center gap-2 text-sm text-muted"><span className="spinner" /> Loading…</p>
      <div className="card p-4 space-y-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-5 rounded-sm bg-surface-2 animate-pulse" style={{ width: `${90 - i * 8}%` }} />
        ))}
      </div>
    </div>
  );
}
