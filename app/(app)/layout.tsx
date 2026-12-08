import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { countToReview, getItems, getSettings } from "@/lib/queries";
import { Nav } from "@/components/Nav";
import { TimezoneSync } from "@/components/TimezoneSync";
import { signOut } from "@/app/actions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { supabase, user } = await requireUser();
  const [settings, items, toReview, owed] = await Promise.all([
    getSettings(supabase),
    getItems(supabase),
    countToReview(supabase),
    supabase.from("splits").select("id", { count: "exact", head: true }).eq("status", "open").then((r) => r.count ?? 0),
  ]);
  const broken = items.filter((i) => i.status === "login_required" || i.status === "expiring" || i.status === "revoked");

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[220px_1fr]">
      <aside className="border-b lg:border-b-0 lg:border-r border-line bg-surface px-3 py-3 lg:py-5 lg:sticky lg:top-0 lg:h-screen flex lg:flex-col gap-3">
        <Link href="/" className="px-3 text-heading font-semibold tracking-tight hidden lg:block">Finance</Link>
        <div className="flex-1 min-w-0"><Nav toReview={toReview} owed={owed} /></div>
        <form action={signOut} className="hidden lg:block px-3">
          <p className="text-xs text-muted truncate mb-1">{user.email}</p>
          <button className="text-xs text-muted link-underline">Sign out</button>
        </form>
      </aside>
      <div className="min-w-0">
        {broken.length > 0 && (
          <div className="bg-warn-bg text-warn-ink text-sm px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {broken.map((b) => b.institution_name).join(", ")} {broken.length === 1 ? "needs" : "need"} you to sign in again. New transactions are paused until you do.
            </span>
            <Link href="/settings" className="font-semibold underline">Reconnect</Link>
          </div>
        )}
        <main className="px-4 sm:px-6 lg:px-8 py-6 max-w-[1280px]">{children}</main>
      </div>
      <TimezoneSync saved={settings.timezone} />
    </div>
  );
}
