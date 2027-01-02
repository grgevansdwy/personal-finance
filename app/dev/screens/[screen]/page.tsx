// Local design preview: real components, made-up data. Development server only.
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { InvestmentsView } from "@/components/InvestmentsView";
import { CreditCardsPanel } from "@/components/CreditCardsPanel";
import { MoneyNowCard } from "@/components/MoneyNowCard";
import { NetWorthCard } from "@/components/NetWorthCard";
import { account401k } from "@/lib/pay";
import { K401Card } from "@/components/K401Card";
import { PayCard } from "@/components/PayCard";
import { PayForm } from "@/components/PayForm";
import { PayView } from "@/components/PayView";
import { OwedList } from "@/components/OwedList";
import { WhatsNew } from "@/components/WhatsNew";
import { sampleAccounts, sampleCards, sampleHistory, sampleHoldings, sampleMoney, sampleOwed, samplePay, sampleRequested, sampleSecurities, sampleToday } from "@/lib/dev/samples";

export const metadata = { title: "Preview · Finance", robots: { index: false } };

const SCREENS = ["investments", "cards", "networth", "owed", "intro", "pay"] as const;
type Screen = (typeof SCREENS)[number];

function Body({ screen }: { screen: Screen }) {
  switch (screen) {
    case "investments":
      return (
        <div className="space-y-5">
          <header className="flex flex-wrap items-end justify-between gap-4 pt-2">
            <div>
              <h1 className="text-3xl sm:text-4xl">Investments</h1>
              <p className="text-muted mt-1.5 text-sm">Retirement, brokerage, and crypto accounts in one place.</p>
            </div>
            <button className="btn btn-primary">Link investments</button>
          </header>
          <InvestmentsView accounts={[...sampleAccounts, account401k(samplePay, "2027-01-20")!]} holdings={sampleHoldings} securities={sampleSecurities} />
          <K401Card profile={samplePay} today="2027-01-20" />
        </div>
      );
    case "cards":
    case "intro":
      return (
        <div className="space-y-6">
          <header>
            <h1 className="text-3xl sm:text-4xl">Credit cards</h1>
            <p className="text-sm text-muted mt-1">Due dates, statements, and what autopay will pay.</p>
          </header>
          <CreditCardsPanel cards={sampleCards} today={sampleToday} needsReconnect={[]} notEnabled={false} />
          {screen === "intro" && <WhatsNew hasBanks />}
        </div>
      );
    case "owed":
      return (
        <div className="space-y-6 max-w-3xl">
          <h1 className="text-3xl sm:text-4xl">Owed to me</h1>
          <OwedList open={sampleOwed} requested={sampleRequested} />
        </div>
      );
    case "pay":
      return (
        <div className="space-y-5">
          <h1 className="text-3xl sm:text-4xl">Pay &amp; benefits</h1>
          <PayCard profile={samplePay} today="2027-01-20" />
          <PayView profile={samplePay} today="2027-01-20" />
          <div className="card p-5"><PayForm profile={samplePay} today="2027-01-20" /></div>
        </div>
      );
    case "networth":
      return (
        <div className="space-y-5">
          <MoneyNowCard accounts={sampleMoney} />
          <section className="grid lg:grid-cols-[3fr_2fr] gap-4">
            <NetWorthCard netWorthCents={8_592_317} cashCents={4_100_000} investmentsCents={4_611_589} liabilitiesCents={119_272} history={sampleHistory} />
          </section>
        </div>
      );
  }
}

export default async function Preview({ params }: { params: Promise<{ screen: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { screen } = await params;
  if (!SCREENS.includes(screen as Screen)) notFound();
  const current = screen === "networth" ? "/" : screen === "owed" ? "/owed" : screen === "investments" ? "/investments" : "/cards";
  return (
    <div className="min-h-screen">
      <AppHeader email="you@example.com" toReview={3} owed={2} current={current} />
      <main className="mx-auto max-w-[1400px] px-4 sm:px-6 pt-6 pb-28 sm:pb-6">
        <Body screen={screen as Screen} />
      </main>
    </div>
  );
}
