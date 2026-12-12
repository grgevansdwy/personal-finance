import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { countToReview, getItems, getSettings } from "@/lib/queries";
import { Nav } from "@/components/Nav";
import { TimezoneSync } from "@/components/TimezoneSync";
import { signOut } from "@/app/actions";
import { WhatsNew } from "@/components/WhatsNew";
import { shouldShowIntro } from "@/lib/intro";
import { isAppOwner } from "@/lib/plaid/credentials";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { supabase, user } = await requireUser();
  const [settings, items, toReview, owed, intro] = await Promise.all([
    getSettings(supabase),
    getItems(supabase),
    countToReview(supabase),
    supabase.from("splits").select("id", { count: "exact", head: true }).eq("status", "open").then((r) => r.count ?? 0),
    supabase.from("user_settings").select("seen_intro").maybeSingle().then((r) => (r.error ? null : (r.data?.seen_intro as number | undefined))),
  ]);
  // A missing column (before the migration) means "don't show", never an error.
  const showIntro = intro !== null && shouldShowIntro(intro, isAppOwner(user.email));
  const broken = items.filter((i) => i.status === "login_required" || i.status === "expiring" || i.status === "revoked");

  const initial = (user.email ?? "?").slice(0, 1).toUpperCase();

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 bg-bg/85 backdrop-blur supports-[backdrop-filter]:bg-bg/70">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 py-3 flex flex-wrap items-center gap-3">
          <Link href="/" className="flex items-center gap-2.5 rounded-full bg-surface border border-line pl-1.5 pr-4 h-[52px]">
            <span className="size-10 rounded-full bg-brand text-brand-ink flex items-center justify-center" aria-hidden>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M9 7h8v8" /></svg>
            </span>
            <span className="font-semibold tracking-tight">Finance</span>
          </Link>
          <div className="order-3 w-full lg:order-none lg:w-auto lg:flex-1 flex lg:justify-center min-w-0">
            <Nav toReview={toReview} owed={owed} />
          </div>
          <details className="relative ml-auto lg:ml-0">
            <summary className="list-none cursor-pointer flex items-center gap-2.5 rounded-full bg-surface border border-line pl-1.5 pr-4 h-[52px]">
              <span className="size-10 rounded-full bg-surface-2 flex items-center justify-center font-semibold" aria-hidden>{initial}</span>
              <span className="hidden sm:block text-sm max-w-44 truncate">{user.email}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
            </summary>
            <div className="absolute right-0 mt-2 w-56 card p-2 shadow-lg z-40">
              <Link href="/cards" className="block rounded-xl px-3 py-2 text-sm hover:bg-surface-2">Credit cards</Link>
              <Link href="/categories" className="block rounded-xl px-3 py-2 text-sm hover:bg-surface-2">Categories</Link>
              <Link href="/connections" className="block rounded-xl px-3 py-2 text-sm hover:bg-surface-2">Connections</Link>
              <form action={signOut}>
                <button className="w-full text-left rounded-xl px-3 py-2 text-sm text-neg hover:bg-surface-2">Sign out</button>
              </form>
            </div>
          </details>
        </div>
      </header>
      {broken.length > 0 && (
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
          <div className="bg-warn-bg text-warn-ink text-sm rounded-2xl px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {broken.map((b) => b.institution_name).join(", ")} {broken.length === 1 ? "needs" : "need"} you to sign in again. New transactions are paused until you do.
            </span>
            <Link href="/connections" className="font-semibold underline">Reconnect</Link>
          </div>
        </div>
      )}
      <main className="mx-auto max-w-[1400px] px-4 sm:px-6 py-6">{children}</main>
      <TimezoneSync saved={settings.timezone} />
      {showIntro && <WhatsNew hasBanks={items.some((i) => i.status !== "disconnected")} />}
    </div>
  );
}
