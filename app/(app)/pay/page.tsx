import { requireUser } from "@/lib/auth";
import { getPayProfile, getSettings } from "@/lib/queries";
import { todayInTz } from "@/lib/dates";
import { PayForm } from "@/components/PayForm";
import { PayView } from "@/components/PayView";

export const metadata = { title: "Pay & benefits · Finance" };

export default async function PayPage() {
  const { supabase } = await requireUser();
  const [settings, profile] = await Promise.all([getSettings(supabase), getPayProfile(supabase)]);
  const today = todayInTz(settings.timezone);
  return (
    <div className="space-y-5">
      <header className="pt-2">
        <h1 className="text-3xl sm:text-4xl">Pay &amp; benefits</h1>
        <p className="text-muted mt-1.5 text-sm">From your paystub. Payroll isn&apos;t connected, so update it when something changes.</p>
      </header>
      {profile && <PayView profile={profile} today={today} />}
      <details className="card p-5" open={!profile}>
        <summary className="cursor-pointer text-base font-semibold">{profile ? "Update details" : "Add your paystub"}</summary>
        <div className="mt-4"><PayForm profile={profile} today={today} /></div>
      </details>
    </div>
  );
}
