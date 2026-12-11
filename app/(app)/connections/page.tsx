import { requireUser } from "@/lib/auth";
import { getAccounts, getItems, getSettings } from "@/lib/queries";
import { ConnectionsPanel } from "@/components/ConnectionsPanel";
import { bankLoginsUsed } from "@/lib/plaid/limits";
import { credsForUser, isAppOwner, itemClientId } from "@/lib/plaid/credentials";
import { PlaidKeysForm } from "@/components/PlaidKeysForm";
import { env } from "@/lib/env";
import { StartDateForm } from "@/components/StartDateForm";

export const metadata = { title: "Connections · Finance" };

export default async function ConnectionsPage() {
  const { supabase, user } = await requireUser();
  const creds = await credsForUser(user);
  const [items, accounts, settings, logs, usedTotal, savedKeys] = await Promise.all([
    getItems(supabase),
    getAccounts(supabase),
    getSettings(supabase),
    supabase.from("sync_log").select("id, item_id, source, webhook_code, added, modified, removed, error, created_at").order("created_at", { ascending: false }).limit(15),
    // A counting hiccup shouldn't take down this page; the link route still enforces the limit.
    creds ? bankLoginsUsed(itemClientId(creds)).catch((e) => { console.warn("bankLoginsUsed:", e); return null; }) : Promise.resolve(0),
    supabase.from("plaid_credentials").select("client_id").eq("plaid_env", env.plaidEnv()).maybeSingle(),
  ]);
  const plaidEnv = process.env.PLAID_ENV === "production" ? "production" : "sandbox";

  return (
    <div className="space-y-8 max-w-4xl">
      <h1 className="text-3xl sm:text-4xl">Connections</h1>

      <PlaidKeysForm
        savedClientId={savedKeys.data?.client_id ?? null}
        isOwner={isAppOwner(user.email)}
        plaidEnv={plaidEnv}
        redirectUri={env.plaidRedirectUri() ?? null}
      />

      <ConnectionsPanel items={items} accounts={accounts} plaidEnv={plaidEnv} usedTotal={usedTotal} canLink={!!creds} />

      <section className="space-y-2">
        <h2 className="text-base">Show transactions from</h2>
        <p className="text-xs text-muted">Older history is downloaded and kept, but hidden everywhere (inbox, totals, charts) until you move this date back.</p>
        <StartDateForm value={settings.start_date} />
        <p className="text-xs text-muted">Time zone: {settings.timezone} (taken from your browser).</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base">Recent sync activity</h2>
        <div className="card overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="label text-left border-b border-line">
                <th className="px-3 py-2 font-semibold">When</th>
                <th className="py-2 pr-3 font-semibold">Bank</th>
                <th className="py-2 pr-3 font-semibold">Trigger</th>
                <th className="py-2 pr-3 font-semibold text-right">New / changed / removed</th>
                <th className="py-2 pr-3 font-semibold">Error</th>
              </tr>
            </thead>
            <tbody>
              {(logs.data ?? []).length === 0 && <tr><td colSpan={5} className="px-3 py-4 text-muted text-center">No syncs yet.</td></tr>}
              {(logs.data ?? []).map((l) => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-1.5 whitespace-nowrap">{new Date(l.created_at).toLocaleString("en-US", { timeZone: settings.timezone, dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="py-1.5 pr-3">{items.find((i) => i.id === l.item_id)?.institution_name ?? "—"}</td>
                  <td className="py-1.5 pr-3">{l.source}{l.webhook_code ? ` · ${l.webhook_code}` : ""}</td>
                  <td className="py-1.5 pr-3 text-right num">{l.added ?? "–"} / {l.modified ?? "–"} / {l.removed ?? "–"}</td>
                  <td className="py-1.5 pr-3 text-neg max-w-64 truncate" title={l.error ?? ""}>{l.error ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
