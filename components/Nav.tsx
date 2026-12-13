"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

const LINKS = [
  { href: "/", label: "Overview", icon: <><path d="M4 11.5 12 5l8 6.5" /><path d="M6 10v9h12v-9" /></> },
  { href: "/transactions", label: "Transactions", icon: <><path d="M5 7h14M5 12h14M5 17h9" /></> },
  { href: "/investments", label: "Investments", icon: <><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></> },
  { href: "/owed", label: "Owed to me", icon: <><circle cx="9" cy="8" r="3.5" /><path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5" /><path d="M17 8h4M19 6v4" /></> },
];

/**
 * Tablet/desktop: a pill of tabs in the header. Phone: a fixed bar at the bottom of the screen.
 * `current` overrides the URL (used by the local design preview).
 */
export function Nav({ toReview, owed, current, variant = "top" }: { toReview: number; owed: number; current?: string; variant?: "top" | "bottom" }) {
  const urlPath = usePathname();
  const path = current ?? urlPath;
  const items = LINKS.map((l) => ({
    ...l,
    active: l.href === "/" ? path === "/" : path.startsWith(l.href),
    count: l.href === "/transactions" ? toReview : l.href === "/owed" ? owed : 0,
  }));

  if (variant === "bottom") {
    return (
      <nav
        aria-label="Main"
        className="sm:hidden fixed bottom-0 inset-x-0 z-40 grid grid-cols-4 border-t border-line bg-surface/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
      >
        {items.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={l.active ? "page" : undefined}
            className={clsx("relative flex flex-col items-center justify-center gap-1 h-16 text-[11px]", l.active ? "text-ink font-semibold" : "text-muted")}
          >
            <span className={clsx("flex items-center justify-center w-12 h-7 rounded-full", l.active && "bg-accent text-accent-ink")}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{l.icon}</svg>
            </span>
            {l.label}
            {l.count > 0 && (
              <span className="num absolute top-1.5 left-1/2 ml-3 text-[10px] leading-4 min-w-4 px-1 rounded-full bg-brand text-brand-ink text-center">{l.count}</span>
            )}
          </Link>
        ))}
      </nav>
    );
  }

  return (
    <nav aria-label="Main" className="flex items-center gap-1 overflow-x-auto rounded-full bg-surface border border-line p-1.5 max-w-full">
      {items.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={l.active ? "page" : undefined}
          className={clsx(
            "flex items-center gap-2 rounded-full px-4 h-10 text-sm whitespace-nowrap transition-colors",
            l.active ? "bg-accent text-accent-ink font-medium" : "text-muted hover:text-ink hover:bg-surface-2",
          )}
        >
          {l.label}
          {l.count > 0 && (
            <span className={clsx("num text-xs rounded-full px-1.5 leading-5 min-w-5 text-center", l.active ? "bg-brand text-brand-ink" : "bg-brand-soft text-brand")}>
              {l.count}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
