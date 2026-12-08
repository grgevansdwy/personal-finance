"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/transactions", label: "Transactions" },
  { href: "/owed", label: "Owed to me" },
  { href: "/categories", label: "Categories & rules" },
  { href: "/settings", label: "Settings" },
];

export function Nav({ toReview, owed }: { toReview: number; owed: number }) {
  const path = usePathname();
  return (
    <nav className="flex lg:flex-col gap-1 overflow-x-auto">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        const count = l.href === "/transactions" ? toReview : l.href === "/owed" ? owed : 0;
        return (
          <Link
            key={l.href}
            href={l.href}
            className={clsx(
              "flex items-center justify-between gap-3 rounded-sm px-3 h-9 text-sm whitespace-nowrap transition-colors",
              active ? "bg-accent-soft text-accent font-semibold" : "text-ink hover:bg-surface-2",
            )}
          >
            {l.label}
            {count > 0 && <span className="num text-xs rounded-sm bg-accent text-accent-ink px-1.5 leading-5">{count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
