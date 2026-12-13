import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { countToReview, getItems, getSettings } from "@/lib/queries";
import { AppHeader } from "@/components/AppHeader";
import { TimezoneSync } from "@/components/TimezoneSync";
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

  return (
    <div className="min-h-screen">
      <AppHeader email={user.email ?? ""} toReview={toReview} owed={owed} />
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
      <main className="mx-auto max-w-[1400px] px-4 sm:px-6 pt-6 pb-28 sm:pb-6">{children}</main>
      <TimezoneSync saved={settings.timezone} />
      {showIntro && <WhatsNew hasBanks={items.some((i) => i.status !== "disconnected")} />}
    </div>
  );
}
