"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

const LINKS = [
  { href: "/", label: "Overview" },
  { href: "/transactions", label: "Transactions" },
  { href: "/owed", label: "Owed to me" },
  { href: "/categories", label: "Categories" },
  { href: "/settings", label: "Settings" },
];

export function Nav({ toReview, owed }: { toReview: number; owed: number }) {
  const path = usePathname();
  return (
    <nav className="flex items-center gap-1 overflow-x-auto rounded-full bg-surface border border-line p-1.5 max-w-full">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        const count = l.href === "/transactions" ? toReview : l.href === "/owed" ? owed : 0;
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "flex items-center gap-2 rounded-full px-4 h-10 text-sm whitespace-nowrap transition-colors",
              active ? "bg-accent text-accent-ink font-medium" : "text-muted hover:text-ink hover:bg-surface-2",
            )}
          >
            {l.label}
            {count > 0 && (
              <span className={clsx("num text-xs rounded-full px-1.5 leading-5 min-w-5 text-center", active ? "bg-brand text-brand-ink" : "bg-brand-soft text-brand")}>
                {count}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
