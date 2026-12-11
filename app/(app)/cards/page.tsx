import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getItems, getSettings } from "@/lib/queries";
import { todayInTz } from "@/lib/dates";
import { getCards } from "@/lib/networth";
import { CreditCardsPanel } from "@/components/CreditCardsPanel";

export const metadata = { title: "Credit cards · Finance" };

export default async function CardsPage() {
  const { supabase } = await requireUser();
  const [settings, cards, items, creditAccts] = await Promise.all([
    getSettings(supabase),
    getCards(supabase),
    getItems(supabase),
    supabase.from("accounts").select("item_id").eq("type", "credit"),
  ]);
  const today = todayInTz(settings.timezone);
  const cardItemIds = new Set((creditAccts.data ?? []).map((a) => a.item_id as string));
  const cardItems = items.filter((i) => i.status !== "disconnected" && cardItemIds.has(i.id));
  const needsReconnect = cardItems.filter((i) => i.liabilities_status === "needs_consent").map((i) => i.institution_name);
  const notEnabled = cardItems.some((i) => i.liabilities_status === "not_enabled");

  return (
    <div className="space-y-6 max-w-4xl">
      <header>
        <h1 className="text-3xl sm:text-4xl">Credit cards</h1>
        <p className="text-sm text-muted mt-1">Due dates, statements, and what autopay will pay.</p>
      </header>
      {cards.length ? (
        <CreditCardsPanel cards={cards} today={today} needsReconnect={needsReconnect} notEnabled={notEnabled} />
      ) : (
        <div className="card p-6 text-sm text-muted">
          No credit cards connected yet. Link the bank that issues your card in <Link href="/connections" className="link-underline text-ink">Connections</Link>.
        </div>
      )}
    </div>
  );
}
