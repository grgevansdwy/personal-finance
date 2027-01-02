import Link from "next/link";
import { Nav } from "@/components/Nav";
import { Logo } from "@/components/Logo";
import { signOut } from "@/app/actions";

/** The sticky top bar: logo, tabs, and the account menu. */
export function AppHeader({
  email,
  toReview,
  owed,
  current,
}: {
  email: string;
  toReview: number;
  owed: number;
  current?: string;
}) {
  const initial = (email || "?").slice(0, 1).toUpperCase();
  return (
    <>
      <header className="sticky top-0 z-30 bg-bg/85 backdrop-blur supports-[backdrop-filter]:bg-bg/70">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 py-3 flex flex-wrap items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-full bg-surface border border-line pl-1.5 pr-4 h-[52px]"
          >
            <Logo size={40} className="rounded-[12px]" />
            <span className="font-semibold tracking-tight">Finance</span>
          </Link>
          <div className="hidden sm:flex order-3 w-full lg:order-none lg:w-auto lg:flex-1 lg:justify-center min-w-0">
            <Nav toReview={toReview} owed={owed} current={current} />
          </div>
          <details className="relative ml-auto lg:ml-0">
            <summary className="list-none cursor-pointer flex items-center gap-2.5 rounded-full bg-surface border border-line pl-1.5 pr-4 h-[52px]">
              <span
                className="size-10 rounded-full bg-surface-2 flex items-center justify-center font-semibold"
                aria-hidden
              >
                {initial}
              </span>
              <span className="hidden sm:block text-sm max-w-44 truncate">
                {email}
              </span>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="text-muted"
                aria-hidden
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <div className="absolute right-0 mt-2 w-56 card p-2 shadow-lg z-40">
              <Link
                href="/pay"
                className="block rounded-xl px-3 py-2 text-sm hover:bg-surface-2"
              >
                Pay &amp; benefits
              </Link>
              <Link
                href="/cards"
                className="block rounded-xl px-3 py-2 text-sm hover:bg-surface-2"
              >
                Credit cards
              </Link>
              <Link
                href="/categories"
                className="block rounded-xl px-3 py-2 text-sm hover:bg-surface-2"
              >
                Categories
              </Link>
              <Link
                href="/connections"
                className="block rounded-xl px-3 py-2 text-sm hover:bg-surface-2"
              >
                Connections
              </Link>
              <form action={signOut}>
                <button className="w-full text-left rounded-xl px-3 py-2 text-sm text-neg hover:bg-surface-2">
                  Sign out
                </button>
              </form>
            </div>
          </details>
        </div>
      </header>
      {/* Outside the header: its backdrop blur would pin a fixed bar to the header instead of the screen. */}
      <Nav variant="bottom" toReview={toReview} owed={owed} current={current} />
    </>
  );
}
